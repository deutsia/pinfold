# Sharing server

Collections shared as a link are kept here. `https://pinfold.deutsia.com/#KEY` holds only a key. The app makes two things from it: the name under which the collection is stored, and the key it is encrypted with. The part after `#` is never sent, so the server can't read what it keeps.

- `PUT /s/NAME` stores an encrypted collection, 4 MB at most and within 320 seconds. What is there is never replaced. One address can store 100 MB a day; of IPv6 the first half counts.
- `GET /s/NAME` gives it out, also within 320 seconds. A year after it was last opened it is deleted.
- `/` is the website, in every language of the app. With a key behind it, it shows only the shared collection and how to open it.

Set up, without root: copy `server.py` and `site` to `~/pinfold-share`, make `~/pinfold-share/data`, put `pinfold-share.service` in `~/.config/systemd/user/`, then `systemctl --user enable --now pinfold-share`. It listens on 127.0.0.1:8791 only.

`pinfold.deutsia.com` gets a Cloudflare tunnel of its own (`pinfold-tunnel.service`), so nothing else on the machine has to restart for it. Bot checks have to be off for this address, because the app can't answer them.

`python3 test_server.py` tests it with a store of its own.
