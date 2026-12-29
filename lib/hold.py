"""Holds one terminal (PTY) and keeps it alive without Dispatcher. Standard library only.
argv: socket cwd rows cols command [args...]
Frames in both directions: [1B type][4B length][data]
in:  D input, R "rows cols", K close (hang up, then kill after 5 s)
out: P pid, S sizes of the recent output ("offset rows cols" per line), B recent output (both once per connection), D output, X exit code
One client at a time; a new one replaces the old one."""
import collections, errno, fcntl, os, pty, select, signal, socket, struct, sys, termios, time

sock_path, cwd, rows, cols, cmd = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5:]
RING, OUT_MAX, KEEP_DEAD = 2 << 20, 4 << 20, 86400
total, sizes = 0, collections.deque()  # all output so far in bytes, and where in it the size changed


def frame(kind, data):
    return kind + struct.pack(">I", len(data)) + data


def resize(r, c):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))
    if sizes and sizes[-1][0] == total:  # nothing was drawn at the previous size
        sizes.pop()
    sizes.append((total, r, c))


lst = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
old_mask = os.umask(0o177)
lst.bind(sock_path)
os.umask(old_mask)
lst.listen(4)
lst.setblocking(False)

go_r, go_w = os.pipe()
pid, fd = pty.fork()
if pid == 0:
    os.close(go_w)
    os.read(go_r, 1)  # wait until the window size is set
    os.close(go_r)
    signal.signal(signal.SIGPIPE, signal.SIG_DFL)  # Python ignores it, the command must not inherit that
    try:
        os.chdir(cwd)
        os.execvp(cmd[0], cmd)
    except OSError as e:
        os.write(2, ("Cannot start %s: %s\r\n" % (cmd[0], e)).encode())
    os._exit(127)
os.close(go_r)
resize(rows, cols)
os.close(go_w)
os.set_blocking(fd, False)
for s in (signal.SIGHUP, signal.SIGINT):
    signal.signal(s, signal.SIG_IGN)

ring, ring_size = collections.deque(), 0
conn, inbuf, out, pending = None, b"", bytearray(), bytearray()
code, dead_at, kill_at, checked = None, 0, 0, 0


def emit(data):
    global ring_size, total
    ring.append(data)
    ring_size += len(data)
    total += len(data)
    while ring_size > RING and len(ring) > 1:
        ring_size -= len(ring.popleft())
    while len(sizes) > 1 and sizes[1][0] <= total - ring_size:
        sizes.popleft()
    if conn:
        out.extend(frame(b"D", data))


def drop():
    global conn, inbuf
    if conn:
        conn.close()
    conn, inbuf = None, b""
    out.clear()


def hang(sig):
    try:
        os.killpg(pid, sig)
    except OSError:
        pass


def finish(status):
    global code, dead_at
    while True:  # last words
        try:
            data = os.read(fd, 65536)
        except OSError:
            break
        if not data:
            break
        emit(data)
    os.close(fd)
    code = os.WEXITSTATUS(status) if os.WIFEXITED(status) else 128 + os.WTERMSIG(status)
    dead_at = time.time()
    if conn:
        out.extend(frame(b"X", str(code).encode()))


eof = False
while True:
    now = time.time()
    if code is None and (eof or now - checked >= 1):
        checked = now
        done, st = os.waitpid(pid, 0 if eof else os.WNOHANG)
        if done:
            finish(st)
    if code is not None and (kill_at or now - dead_at > KEEP_DEAD) and (not out or now - dead_at > 2):
        break
    if code is None and kill_at and now > kill_at:
        hang(signal.SIGKILL)
        kill_at = now + 5
    rd = [lst] + ([conn] if conn else []) + ([fd] if code is None and not eof and len(out) < OUT_MAX else [])
    wr = ([conn] if conn and out else []) + ([fd] if code is None and pending else [])
    r, w, _ = select.select(rd, wr, [], 1 if code is None else 5)
    if fd in r and code is None:
        try:
            data = os.read(fd, 65536)
            if data:
                emit(data)
            else:
                eof = True
        except OSError as e:
            if e.errno not in (errno.EAGAIN, errno.EINTR):
                eof = True
    if fd in w and code is None:
        try:
            del pending[:os.write(fd, bytes(pending[:65536]))]
        except OSError as e:
            if e.errno not in (errno.EAGAIN, errno.EINTR):
                pending.clear()
    if conn and conn in w:
        try:
            del out[:conn.send(bytes(out[:262144]))]
        except BlockingIOError:
            pass
        except OSError:
            drop()
            continue
    if conn and conn in r:
        try:
            chunk = conn.recv(262144)
        except BlockingIOError:
            chunk = None
        except OSError:
            chunk = b""
        if chunk == b"":
            drop()
        elif chunk:
            inbuf += chunk
            while len(inbuf) >= 5:
                n = struct.unpack(">I", inbuf[1:5])[0]
                if len(inbuf) < 5 + n:
                    break
                kind, body, inbuf = inbuf[:1], inbuf[5:5 + n], inbuf[5 + n:]
                if kind == b"D" and code is None:
                    pending.extend(body)
                elif kind == b"R" and code is None:
                    try:
                        a, b = body.split()
                        resize(int(a), int(b))
                    except (ValueError, OSError, struct.error):
                        pass
                elif kind == b"K" and not kill_at:
                    kill_at = now + 5
                    if code is None:
                        hang(signal.SIGHUP)
    if lst in r:
        try:
            c, _ = lst.accept()
        except OSError:
            continue
        drop()
        conn = c
        conn.setblocking(False)
        start = total - ring_size
        marks = "\n".join("%d %d %d" % (max(0, at - start), r, c) for at, r, c in sizes)
        out.extend(frame(b"P", str(pid).encode()) + frame(b"S", marks.encode()) + frame(b"B", b"".join(ring)))
        if code is not None:
            out.extend(frame(b"X", str(code).encode()))
try:
    os.unlink(sock_path)
except OSError:
    pass
