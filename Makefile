.PHONY: build web web-cf test test-web test-cf deploy-cf dev clean

web:
	cd web && pnpm install --frozen-lockfile && pnpm build

web-cf:
	cd web && pnpm install --frozen-lockfile && pnpm build:cf

build: web
	go build -trimpath -o Meow-Politics-Helper .

test:
	go vet ./... && go test -race ./...

test-web:
	cd web && pnpm typecheck && pnpm lint && pnpm test

test-cf:
	cd cloudflare && pnpm install --frozen-lockfile && pnpm typecheck && pnpm test

deploy-cf: web-cf
	cd cloudflare && pnpm install --frozen-lockfile && pnpm run deploy

dev:
	cd web && pnpm dev

clean:
	rm -rf web/dist web/node_modules cloudflare/node_modules cloudflare/.wrangler
