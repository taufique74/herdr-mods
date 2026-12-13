#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
  printf 'Usage: sh install-remote.sh MACHINE\n' >&2
  exit 2
fi

source_dir=$(CDPATH= cd "$(dirname "$0")/mods/over9k-todos" && pwd)
tar --no-xattrs -C "$source_dir" -cf - todo.sh todo-cross.py | hc exec -i --timeout 20 --on "$1" -- sh -c '
  set -eu
  umask 077
  bin="$HOME/.local/bin"
  cli="$HOME/.local/share/over9k/cli"
  stage=$(mktemp -d)
  trap "rm -rf -- \"\$stage\"" EXIT
  tar -xf - -C "$stage" todo.sh todo-cross.py
  cat > "$stage/todo" <<\WRAPPER
#!/bin/sh
exec sh "$HOME/.local/share/over9k/cli/todo.sh" "$@"
WRAPPER

  check() {
    if [ -L "$2" ] || { [ -e "$2" ] && { [ ! -f "$2" ] || ! cmp -s "$1" "$2"; }; }; then
      printf "Existing file differs: %s\n" "$2" >&2
      exit 1
    fi
  }

  put() {
    if [ ! -f "$2" ]; then
      temp=$(mktemp "${2}.XXXXXX")
      install -m "$3" "$1" "$temp"
      mv -n "$temp" "$2"
      [ ! -e "$temp" ] || rm -- "$temp"
      check "$1" "$2"
    fi
  }

  check "$stage/todo" "$bin/todo"
  check "$stage/todo.sh" "$cli/todo.sh"
  check "$stage/todo-cross.py" "$cli/todo-cross.py"
  mkdir -p "$bin" "$cli"
  put "$stage/todo.sh" "$cli/todo.sh" 700
  put "$stage/todo-cross.py" "$cli/todo-cross.py" 600
  put "$stage/todo" "$bin/todo" 700
  printf "Installed %s\n" "$bin/todo"
  command -v todo || printf "Use ~/.local/bin/todo in shells without ~/.local/bin on PATH.\n"
'
