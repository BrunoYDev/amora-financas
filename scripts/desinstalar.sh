#!/usr/bin/env bash
set -eu
nome=${1:-pessoal}
[[ "$nome" =~ ^[a-zA-Z0-9_-]+$ ]] || exit 2
systemctl --user disable --now "amora-$nome.service"
rm -f "$HOME/.config/systemd/user/amora-$nome.service"
systemctl --user daemon-reload
echo "Serviço removido. Dados preservados em $HOME/.local/share/amora/$nome/private."
