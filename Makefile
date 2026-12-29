.PHONY: build web test test-web dev clean

web:
	cd web && pnpm install --frozen-lockfile && pnpm build

build: web
	go build -trimpath -o Meow-Politics-Helper .

test:
	go vet ./... && go test -race ./...

test-web:
	cd web && pnpm typecheck && pnpm lint && pnpm test

dev:
	cd web && pnpm dev

clean:
	rm -rf web/dist web/node_modules
