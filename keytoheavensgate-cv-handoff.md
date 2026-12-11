# CV handoff: keytoheavensgate

Source material for adding the **keytoheavensgate** project to Ayrton Bastias's CV. It covers this project only; get contact details, education, other work, the target role, and the CV's language and format from Ayrton.

Every fact here was checked against the code, the git history or the live sites on 2026-12-07. Build the project entry from these facts alone. Ask Ayrton for anything missing, such as user numbers or impact.

## In one line

A private video-sharing platform for a small, invite-only group: upload a recording from the browser or the Windows right-click menu, and get a link that plays inline in Discord.

## Basics

- **Author:** Ayrton Bastias, the only human committer in all four repositories
- **Type:** personal project
- **Period:** started 30 November 2026; latest commits 6 December 2026
- **Status:** both sites are live; Desktop App at version 0.2.0
- **How it was built:** with Claude Code as a coding assistant. Most commits carry a Claude co-author line, visible in the public repositories. Ask Ayrton how to word this on the CV.

| Part | What it is | Link | Code |
| --- | --- | --- | --- |
| Web app | Upload, manage and share videos | https://videos.keytoheavensgate.me (login required) | https://github.com/bastias1/keytoheavensgate-videos (public) |
| Desktop App | Windows right-click uploader | Installer is offered inside the web app | https://github.com/bastias1/keytoheavensgate-video-desktop (public) |
| Front Page | Interactive 3D page at the main domain | https://keytoheavensgate.me | https://github.com/bastias1/keytoheavensgate (public) |
| Brand | Logo, custom font, style guide | none | private |

Screenshots are in the web app repository under `docs/images/`.

## How the parts fit together

1. The browser or the Desktop App checks the video on the user's computer.
2. The web app authorises the upload with a signed URL, and the file goes straight to Cloudflare R2 without passing through the web server.
3. The web app records the video in Postgres and returns a share link.
4. Discord reads the share page's meta tags and shows a player in the chat.

The Desktop App uses the web app's API and accounts. The Front Page is a separate deployment that links to the web app. The Front Page and the Desktop App take their logo and custom font from the brand repository.

## Web app

**Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui, Neon Postgres, Drizzle ORM, Better Auth, Cloudflare R2, Video.js, Vitest. Hosted on Vercel.

- Direct-to-storage uploads of up to 2 GB per video, with progress and cancel.
- Checks the MP4 in the browser (H.264 video, AAC audio, dimensions, size) before uploading, and explains how to fix a file Discord can't play. This avoids server-side video conversion.
- Share pages that play inline in Discord. Videos over 80 MB show a large thumbnail that links to the page instead.
- Invite-only accounts, with an admin panel to manage users and videos. Resetting a password signs that user out everywhere.

## Desktop App (Windows)

**Stack:** Tauri 2, Rust, React 19, TypeScript, Vite, Tailwind CSS 4, FFmpeg. Ships as an NSIS installer.

- Adds "Send to keytoheavensgate" to the right-click menu of `.mp4` and `.mkv` files, uploads one or several, and copies the share link to the clipboard.
- Repackages OBS `.mkv` recordings as `.mp4` on the user's computer without re-encoding. FFmpeg is downloaded on first use and verified by SHA-256.
- Streams files from disk in 1 MB chunks and retries once on a storage server error.
- Keeps the remembered session token in Windows Credential Manager and never stores the password.
- Opens the web app already signed in, through a token that works once and expires after a minute.
- Reads the upload limits from the web app, so changing a limit needs no new release.

## Front Page and brand

**Stack:** Next.js 16, three.js (WebGL), TypeScript.

- A 3D scene of an eye that follows the cursor, circled by rotating bands of text.
- Adapts to the device: lighter settings on touch screens, lower resolution when the frame rate drops, and a still image without WebGL.
- Original logo and "Gate Script", a custom alphabet built as a web font by script.

## Quality

- 169 automated tests pass: 86 in the web app, and 83 in the Desktop App (47 TypeScript, 36 Rust). The Front Page has its own tests, not counted here.
- Six architecture decision records in the web app repository explain the main technical choices.

## Skills this project supports

Full-stack TypeScript, React and Next.js, Rust, Windows desktop development, REST API design, authentication, PostgreSQL, cloud object storage, video formats, WebGL, automated testing, AI-assisted development.

## Draft CV entry

Adapt the length and emphasis to the target role.

> **keytoheavensgate** | Personal project, 2026
> *Next.js, TypeScript, Rust, Tauri, PostgreSQL, Cloudflare R2, three.js*
>
> - Built and deployed a private video-sharing platform made up of a web app, a Windows desktop app and an interactive 3D front page.
> - Designed direct-to-storage uploads of up to 2 GB and on-device video checks, removing the need for server-side video conversion.
> - Developed a Tauri and Rust desktop app that uploads recordings from the Windows right-click menu and copies a link that plays inline in Discord.
> - Covered the web and desktop apps with 169 automated tests.
