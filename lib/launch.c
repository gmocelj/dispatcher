// The program inside Dispatcher.app. macOS names the app that started a program when it asks for permission,
// so the service starts node through this one: launch node service-run.mjs. It only passes signals on and waits.
// node gets the reading end of a pipe as its input, so it notices when this program is gone and stops too.
#include <signal.h>
#include <spawn.h>
#include <sys/wait.h>
#include <unistd.h>
extern char **environ;
static volatile pid_t child;
static void pass(int s) { if (child > 0) kill(child, s); }
int main(int n, char **a) {
  int st, p[2], sigs[] = { SIGTERM, SIGINT, SIGHUP };
  sigset_t block, old;
  posix_spawnattr_t at;
  posix_spawn_file_actions_t f;
  if (n < 2 || pipe(p)) return 64;
  sigemptyset(&block);
  for (int i = 0; i < 3; i++) sigaddset(&block, sigs[i]);
  sigprocmask(SIG_BLOCK, &block, &old); // a signal that comes before node is started must not get lost
  posix_spawnattr_init(&at);
  posix_spawnattr_setsigmask(&at, &old);
  posix_spawnattr_setflags(&at, POSIX_SPAWN_SETSIGMASK);
  posix_spawn_file_actions_init(&f);
  posix_spawn_file_actions_adddup2(&f, p[0], 0);
  posix_spawn_file_actions_addclose(&f, p[0]);
  posix_spawn_file_actions_addclose(&f, p[1]);
  pid_t pid;
  if (posix_spawn(&pid, a[1], &f, &at, a + 1, environ)) return 127;
  child = pid;
  close(p[0]);
  for (int i = 0; i < 3; i++) signal(sigs[i], pass);
  sigprocmask(SIG_SETMASK, &old, 0);
  while (waitpid(pid, &st, 0) < 0) ;
  child = 0;
  return WIFEXITED(st) ? WEXITSTATUS(st) : 128 + WTERMSIG(st);
}
