#!/usr/bin/env bash
set -eu
umask 077
nome=${1:-demo}
porta=${2:-8765}
[[ "$nome" =~ ^[a-zA-Z0-9_-]+$ && "$porta" =~ ^[1-9][0-9]{3,4}$ ]] && (( porta < 65536 && porta > 1023 )) || exit 2
cd -- "$(dirname -- "$0")"
dest="$HOME/.local/share/amora/$nome"
unit="amora-$nome.service"
mkdir -p "$dest/app" "$dest/private" "$HOME/.config/systemd/user"
cp automation.py notify.cjs sw.js pwa.js amora-192.png amora-512.png amora-badge.png app.py pluggy.py engine.js ui.js style.css index.html "$dest/app/"
cat > "$HOME/.config/systemd/user/$unit" <<UNIT
[Unit]
Description=Amora $nome
[Service]
ExecStart=/usr/bin/python3 -B "%h/.local/share/amora/$nome/app/app.py" "%h/.local/share/amora/$nome/private" $porta
UMask=0077
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
[Install]
WantedBy=default.target
UNIT
if [[ ${AMORA_VERIFY_ONLY:-} == 1 ]]; then exit 0; fi
systemctl --user daemon-reload
systemctl --user enable "$unit"
systemctl --user restart "$unit"
sleep 1
systemctl --user is-active "$unit"
echo "http://127.0.0.1:$porta"
echo "Abra o arquivo privado de acesso em $dest/private/access"
echo 'Para iniciar antes do login, habilite linger conforme o README.'
