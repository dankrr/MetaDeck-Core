# MetaDeck Core

A lean fork of [Xriuk/MetaDeck](https://github.com/Xriuk/MetaDeck), originally developed by the [EmuDeck project](https://github.com/EmuDeck/MetaDeck).

This fork focuses on two things: game information and RetroAchievements inside Steam's library pages. Native Steam game information and achievements remain untouched.

- Existing non-launcher metadata providers, including Steam, LizardByte GameDB, GameTDB, TitleDB, SerialStation, DBox, Flathub, RAWG, Emulation General Wiki and RetroAchievements.
- RetroAchievements progress and achievement sets, using the player's existing RetroAchievements account.
- Manual library refresh, per-game error handling, and last-scan results under Settings.
- No launcher integration, separate emulator trophy providers, compatibility ratings, or performance test results.

ROM ID resolvers remain where required to identify games for metadata or RetroAchievements.

## Build

```sh
pnpm install --frozen-lockfile
pnpm run build
node tests/scan-report.cjs
decky plugin build
```

Install the resulting ZIP through Decky's developer settings. Back up the original plugin and its settings first. This is a separate fork; it is not an official EmuDeck release.

## Credits

See the [upstream project](https://github.com/Xriuk/MetaDeck) and its history for original contributors and third-party tools. This fork retains the original GPL-3.0 license.

### Scan recovery

Metadata Full, Quick, and Retry Failed scans checkpoint completed games in a
temporary SQLite journal. If Steam exits or the network drops, reopen MetaDeck
and select **Resume interrupted scan**. Previously committed entries are skipped;
up to one small, uncommitted batch may be repeated. The checkpoint is removed once
the completed cache is atomically written. The main panel and completion toast
show passed, failed, and unmatched counts. Achievement refreshing is separate.
