![Stratosphere · Local networks](docs/project-banner.svg)

# Stratosphere

Stratosphere turns a computer on your local network into a self-hosted file server. Run the Qt desktop app on the host, then use a browser on another device to browse and transfer files.

[**Download for Windows x64**](https://github.com/Haider-Abbas-Official/Stratosphere/releases/latest) · [Screenshots](#screenshots) · [Technology and source](#technology-and-source)

## Quick start

1. Download **Stratosphere-Windows-x64.zip** from the [latest release](https://github.com/Haider-Abbas-Official/Stratosphere/releases/latest) and extract the archive.
2. Start Stratosphere on the computer that will host the files.
3. On a second device connected to the same local network, open the host IP address and port in a browser.

## How sharing works

![Start the Windows host, open its LAN address, and share files](docs/sharing-workflow.svg)

## Features

- **Self-hosted storage** · Manage files from a computer you control.
- **Browser access** · Download files directly from the list, search and group files by date or size, and switch from the default Light theme to Dark whenever you like.
- **Bulk downloads** · Check the files you want and select **Download selected** to save them in one ZIP.
- **Pocket** · Paste formatted text or images, or use **Add image** if your phone’s browser doesn’t share clipboard images with the page. Select **Save Pocket** to share it.
- **Resumable uploads** · Share up to 50 GB across 1,000 files per batch and resume interrupted transfers.
- **Desktop host** · Use the Qt application to run the service, with a Node.js backend for browser requests.

## Screenshots

### Desktop dashboard

![Stratosphere v2.1.0 Windows dashboard with sample files](docs/screenshots/desktop.jpg)

### Browser interface in Dark and Light modes

![Stratosphere file browser in Dark mode](docs/screenshots/web-dark.jpg)

![Stratosphere file browser in Light mode](docs/screenshots/web-light.jpg)

## Technology and source

The `Source/` folder contains the C++ and Qt Widgets desktop app, Node.js backend, and HTML, CSS, and JavaScript browser client.

Created by [Haider Abbas](https://github.com/Haider-Abbas-Official).
