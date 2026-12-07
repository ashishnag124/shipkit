# ShipKit

A Mac app that gets a non-technical person fully set up so [Claude Code](https://claude.com/claude-code) can build, ship and share real web and iPhone apps for them.

It installs the developer toolkit, walks through creating and connecting accounts (GitHub, Cloudflare, a domain, optionally Railway and Apple's App Store), checks that each one really works, keeps secrets privately on the Mac, and tells Claude Code what is set up.

> **Status: early development.** There is no download yet. Mac only.

## Develop

```bash
npm install
npm run dev     # open the app
npm test        # unit tests
npm run lint
npm run dist    # local unsigned build into dist/
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/DECISIONS.md](docs/DECISIONS.md).

## License

MIT
