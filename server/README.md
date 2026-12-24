# Sharing server

Collections shared as a link are kept here. `https://pinfold.deutsia.com/#KEY` holds only a key. The app makes two things from it: the name under which the collection is stored, and the key it is encrypted with. The part after `#` is never sent, so the server can't read what it keeps.

- `PUT /s/NAME` stores an encrypted collection, 4 MB at most. What is there is never replaced.
- `GET /s/NAME` gives it out. A year after it was last opened it is deleted.
- `/` is the page people see without the app.

Set up: `podman build -t pinfold-share .`, put `pinfold-share.container` in `~/.config/containers/systemd/`, then `systemctl --user daemon-reload && systemctl --user start pinfold-share`. In the Cloudflare tunnel, lead `pinfold.deutsia.com` to `http://127.0.0.1:8791`. Bot checks have to be off for this address, because the app can't answer them.
