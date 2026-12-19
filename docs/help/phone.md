---
title: Use the board from your phone
group: Set up
order: 35
pages: settings, board, agents, schedules, projects
---

The board stays on your Mac. A phone reaches it over a private network you run, such as Tailscale, set up below, and never over the open internet. Remote access is off until you turn it on. Until then, only the Mac itself can use the board.

## Turn remote access on

1. Make a password. In the board's folder, run:

   ```sh
   npm run board:password
   ```

   It asks for the password twice and prints a line starting `AGENT_BOARD_PASSWORD_HASH=`. Put that line in the board's env file, `~/.config/agent-board/env`. Keep it there, not in a shell profile or a launchd file. The board keeps only this hash, never the password, and agents never get it.

2. In the same file, set `AGENT_BOARD_REMOTE_HOST` to the name your phone will open, such as `my-mac.example-tailnet.ts.net`:

   ```sh
   AGENT_BOARD_REMOTE_HOST=my-mac.example-tailnet.ts.net
   AGENT_BOARD_PASSWORD_HASH=scrypt:…
   ```

3. Restart the board. When it starts, the server says either "Remote access is on for my-mac.example-tailnet.ts.net: requests for it need the password." or why remote access is off, such as one of the two being missing.

Only requests for that name ask for the password. On the Mac, `localhost` stays open as before.

Open the address on the phone and the board asks you to log in, then takes you back to the page you opened. A login lasts 30 days after you last use it. Making a new password logs every device out.

After 5 wrong passwords in a row, logins wait 1 minute, and the wait doubles with each further wrong password, up to 1 hour. Restarting the board clears the wait. Logins and wrong passwords are written only to the board's log.

## Keep it running: npm run serve

`npm run dev` is for working on the board, on the Mac only: opened by the remote name, its pages show an empty board and never ask you to log in. For a board that stays up, and for using it from your phone, use:

```sh
npm run serve
```

It builds the board first, then runs it beside the server. **Ctrl-C** stops both, as with `npm run dev`. It does not rebuild when the board's code changes: run it again to pick up new code.

If you change the ports, set `PORT` and `BOARD_PORT` where `npm run serve` starts, such as in the launchd file below. Don't set them only in the env file: the board would still send its requests to the server's old port.

## Start it at login with launchd

launchd, the Mac's own service manager, can start `npm run serve` when you log in and start it again if it stops. Save this file as `~/Library/LaunchAgents/local.agent-board.plist`. Change the paths to yours: the board's folder, your home folder, and the `PATH` line.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>local.agent-board</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/npm</string>
    <string>run</string>
    <string>serve</string>
  </array>
  <key>WorkingDirectory</key>
  <string>/Users/you/code/agent-board</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/Users/you/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>60</integer>
  <key>StandardOutPath</key>
  <string>/Users/you/Library/Logs/agent-board.log</string>
  <key>StandardErrorPath</key>
  <string>/Users/you/Library/Logs/agent-board.log</string>
</dict>
</plist>
```

- **`ProgramArguments`** needs npm's full path. `command -v npm` prints it.
- **`WorkingDirectory`** is the board's own folder, where you cloned it. Don't use one of the task folders the board makes, or it serves that task's branch.
- **`PATH`** must hold the folders of `node`, `claude`, `gh` and `git`, since launchd starts with only the system folders. `dirname $(command -v node claude gh git)` prints them.
- **`ThrottleInterval`** makes launchd wait a minute between starts, so a board that fails to build is not rebuilt every few seconds.
- The log file collects everything the board prints, including the remote access line and logins.

Then, in a terminal:

```sh
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.agent-board.plist   # load it and start the board
launchctl kickstart -k gui/$(id -u)/local.agent-board                             # restart it, for new code
launchctl bootout gui/$(id -u)/local.agent-board                                  # stop it and don't restart
```

Stopping or restarting it stops running tasks, as **Ctrl-C** does. They pick up where they left off at the next start. While it is loaded, don't also run `npm run dev` on the same ports: stop it with `bootout` first, or give `npm run dev` other ports, such as `PORT=4401 BOARD_PORT=4400 npm run dev`. Ports alone don't give it its own cards: both boards read the same database.

It does not pick up new code by itself. After pulling or changing the board, restart it with `kickstart -k`: it builds again before it starts.

## With Tailscale

Tailscale makes a private network between your own devices, called a tailnet. These steps make the board reachable from your phone and nothing else.

1. **Install Tailscale** on the Mac and on the phone, and log both into the same tailnet.
2. **Turn on MagicDNS and HTTPS certificates** in the Tailscale admin console, under DNS. The Mac then has a name like `my-mac.example-tailnet.ts.net`. That full name is your `AGENT_BOARD_REMOTE_HOST`.
3. **Serve the board on the tailnet.** On the Mac, run:

   ```sh
   tailscale serve --bg 4310
   ```

   The board is then at `https://my-mac.example-tailnet.ts.net/`, on port 443, with a certificate. Use the board's port if you changed it. The setting stays across restarts. `tailscale serve status` shows what is served, and `tailscale serve reset` turns it off.

4. **Never run `tailscale funnel`.** It would put the board's login page on the open internet, where anyone can try passwords.
5. **Let only the phone reach the Mac.** By default, every device in a tailnet can reach every other. In the admin console's access controls, replace the default rule that allows everything with one grant from the phone to the Mac on 443:

   ```json
   {
     "hosts": {
       "my-mac": "100.x.y.z",
       "my-phone": "100.a.b.c"
     },
     "grants": [{ "src": ["my-phone"], "dst": ["my-mac"], "ip": ["tcp:443"] }]
   }
   ```

   Use the addresses the admin console shows for your devices, or tags. Grants only allow, so anything you no longer grant is blocked. This also cuts any other access between your devices that the default rule gave, such as SSH or file sharing: add a grant for each one you still want.

6. **Keep the Mac awake.** In System Settings, under Battery (or Energy), turn on preventing automatic sleep when the display is off, for when it is on power. Or run `sudo pmset -c sleep 0`. A laptop with its lid closed still sleeps, unless it has an external display attached.
7. **Keep the phone on the tailnet.** On Android, turn on Always-on VPN for Tailscale, usually under Settings → Network → VPN, then the gear next to Tailscale. Set the Tailscale app's battery use to Unrestricted, so the phone does not stop it in the background. Menu names vary from phone to phone.
8. **Open `https://my-mac.example-tailnet.ts.net/` on the phone** and log in.

## On the phone

- **Add it to your home screen** to open the board like an app, without the browser's bars. On an iPhone, tap Share, then **Add to Home Screen**. On Android, open the browser's menu and tap **Add to Home screen** or **Install app**. The board still needs your Mac: nothing works offline.
- **Menu**, at the top of every page, opens the projects, the pages, help and the rest of the sidebar.
- **The Board** shows its filters as tabs across the top, each with its count; swipe them sideways to see them all. Each tab is a link, so you can bookmark one. Tap a card to open it over the whole screen, with the same buttons as the panel beside the list on the Mac: answer its questions, use a suggested reply, **Approve** or send it back. **← Board**, or your phone's own back, takes you back to the list. **Open card ↗** opens the card's page, which works on the phone too.
- **New card** fills the screen. Its chain and templates are below the goal; **Cancel** and **Add to Backlog** stay at the bottom.
- **Editing a card's chain** lists its tasks down the screen. Tap **↑** or **↓** to move a task, since dragging doesn't work on a phone; tap a **+** to add an agent there, or an agent's name to give its task another.
- **Agents** and **Projects** show their lessons, agents or projects as a row of tiles at the top; swipe it sideways and tap one to open it below. A project's branches are listed one under another, each with its tick on the left.
- **Schedules** lists every schedule, webhook and GitHub issue source; tap one and the page scrolls down to it.
- **+ Agent from skill** needs a skill folder, which a phone's browser usually can't pick: make agents on the Mac.

## When it does not work

- **The board keeps showing the login page.** Your login is missing or expired, or the phone's browser does not keep cookies for the board. Log in again.
- **"This server only answers requests sent to localhost, 127.0.0.1 or the board's remote host."** The name you opened is not `AGENT_BOARD_REMOTE_HOST`. Check that it is the Mac's full name, and that the board was restarted after you set it.
- **"Too many wrong passwords: try again in …"** Wait the time it says, or restart the board.
- **The board is empty, with every count at 0, and no login page.** The board runs with `npm run dev`, whose pages work only on the Mac itself. Run it with `npm run serve`, or restart the launchd service.
- **The page does not load at all.** Check that the phone is on the tailnet, that the Mac is awake, that `tailscale serve status` lists the board's port, and the board's log for why it stopped.
