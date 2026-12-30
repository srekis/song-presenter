.PHONY: up install release

# Nainstaluje závislosti (pouze lokální prostředí).
install:
	pnpm install

# Spustí aplikaci lokálně přes Angular dev server (pouze lokální prostředí).
up:
	pnpm --filter @song-presenter/angular dev

# Release: lint + testy + push na main (spustí GitHub deploy workflow).
release:
	./scripts/release.sh
