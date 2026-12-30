.PHONY: up install

# Nainstaluje závislosti (pouze lokální prostředí).
install:
	pnpm install

# Spustí aplikaci lokálně přes Angular dev server (pouze lokální prostředí).
up:
	pnpm --filter @song-presenter/angular dev
