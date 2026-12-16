# Only the outer Herdr shell owns this terminal's recovery file.
[[ -o interactive && -n $HC_TERMINAL_ID && $HC_TERMINAL_ID != *[^a-zA-Z0-9_.-]* ]] || return 0
[[ $HERDR_HISTORY_OWNER != $HC_TERMINAL_ID ]] || return 0
export HERDR_HISTORY_OWNER=$HC_TERMINAL_ID
typeset -g _herdr_history_file="$HOME/.local/state/herdr-history/pane-$HC_TERMINAL_ID"

_herdr_history_restore() {
  local line pattern='^(claude|codex) ([0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})$'
  [[ -f $_herdr_history_file ]] || return 0
  line=$(<"$_herdr_history_file")
  if [[ $line =~ $pattern ]]; then
    if [[ $match[1] == claude ]]; then
      print -z -- "claude --resume $match[2]"
    else
      print -z -- "codex --no-daemon resume $match[2]"
    fi
  fi
}
_herdr_history_clear() {
  [[ ! -f $_herdr_history_file ]] || command rm -f -- "$_herdr_history_file"
}
_herdr_history_restore
autoload -Uz add-zsh-hook
add-zsh-hook precmd _herdr_history_clear
