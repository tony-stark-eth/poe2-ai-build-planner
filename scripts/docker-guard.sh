# Sourced by every script that starts a container (app/build.sh, app/engine/*.sh, scripts/datamine/pob-export/*.sh).
# On the development machine, which also runs other heavy stacks, a test container without a limit took 16.7 GB and a run
# like it froze the machine (8 December 2026). So `docker run` here
#   - gets a memory limit without extra swap (PLANNER_DOCKER_MEMORY, default 6g), and
#   - waits for a lock shared by every worktree and agent, so that only one of our containers runs at a time.
# GitHub's runners are left alone (one job per machine, the live specs need their memory).
# PLANNER_DOCKER_PARALLEL=1 skips the lock for a caller that knows it is alone.
docker() {
  if [ "${1:-}" != "run" ] || [ "${GITHUB_ACTIONS:-}" = "true" ]; then
    command docker "$@"
    return
  fi
  shift
  local memory="${PLANNER_DOCKER_MEMORY:-6g}"
  local args=(run --memory="$memory" --memory-swap="$memory")
  if [ "${PLANNER_DOCKER_PARALLEL:-}" = "1" ] || [ -n "${PLANNER_DOCKER_LOCKED:-}" ]; then
    command docker "${args[@]}" "$@"
    return
  fi
  local lock="${XDG_RUNTIME_DIR:-${HOME}/.cache}/poe2-planner-docker.lock"
  local status=0
  (
    flock -n 9 || {
      echo "docker-guard: another container of the planner runs; waiting for it (lock $lock)" >&2
      flock 9
    }
    PLANNER_DOCKER_LOCKED=1 command docker "${args[@]}" "$@"
  ) 9>"$lock" || status=$?
  return "$status"
}
