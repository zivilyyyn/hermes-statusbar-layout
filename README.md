# Hermes Status Bar Layout

An unofficial desktop plugin for the **Portal** interface in [Hermes Agent](https://github.com/NousResearch/hermes-agent). It makes the bottom status bar wrap as the window narrows and lets you reorder the plugin items it can reliably identify.

## Features

- Automatically uses **one to four rows**, based on the current window and item widths. If more than four rows would be needed, it falls back to the built-in single-row layout, with the right end kept in view.
- Groups recognized built-in items on the right in Hermes's default order. It does not turn on items you have hidden. Unrecognized items still participate in wrapping, but are not individually sortable.
- **Settings → Plugins → 状态栏排序** (Status bar ordering) lists movable items from right to left. Preferences stay local to the client. This preview uses Chinese settings labels.

## Install manually

1. Download the repository ZIP and extract it. Copy the **`context-meter-right`** folder under your Hermes data directory's **`desktop-plugins`** folder, so the entry point is `desktop-plugins/context-meter-right/plugin.js`. On macOS the default data directory is `~/.hermes`; on Windows use the `HERMES_HOME` of your Hermes installation.
2. In Hermes Desktop, use the command palette (**⌘K** or **Ctrl+K**) and run **Reload desktop plugins**. Open the Portal status bar and resize the window to check the layout.
3. To remove the layout, disable **Context Meter Right** in Hermes's plugin settings, or move its folder out of `desktop-plugins` and reload.

## Compatibility and limitations

This is an **experimental, standalone release**, not a Hermes Marketplace listing. It was developed against the Hermes Desktop 0.23.6 Portal UI. The combined layout was exercised in Chromium and the two-row baseline was tried on Windows Desktop. These checks do not establish compatibility with other builds or every desktop size and scale.

The plugin inspects the rendered status bar, measures element widths, and applies scoped styles. It does not move or replace the original buttons or rebind their actions. Visual ordering does not change keyboard Tab order. Internal markup and styles can change across Hermes releases, so a newer release may need an updated plugin. The mobile System panel stays under Hermes's control.

The plugin does not need a service, an API key, or third-party dependencies. It does not send status bar data to any server. This project is not affiliated with or endorsed by Nous Research.

## License

MIT. See [LICENSE](LICENSE).
