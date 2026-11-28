# Contributing to `@skillfullstack/webintel`

## Development Workflow
1. Create a feature branch from `main` (`feat/...`, `fix/...`, `docs/...`).
2. Follow the layered DAG architecture in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
3. Use **Conventional Commits** for commit messages and PR titles (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`).
4. Before opening a PR, verify all gates locally:
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```
5. Squash-merge is enforced on `main` to preserve a clean linear commit history.
