# QUAR Engine - Makefile
# Build automation for Rust/WASM and TypeScript SDK

.PHONY: all build build-dev build-release test test-pkg test-site test-skill lint clean setup serve help site pages

# Default target
all: build

# Setup development environment
setup:
	@echo "Setting up QUAR Engine development environment..."
	@which rustup > /dev/null || (echo "Please install Rust: https://rustup.rs" && exit 1)
	@rustup target add wasm32-unknown-unknown
	@which wasm-pack > /dev/null || cargo install wasm-pack
	@cd sdk && npm install
	@echo "Setup complete!"

# Build WASM module (development)
build-dev:
	@echo "Building WASM (development)..."
	wasm-pack build --target web --dev --out-dir pkg

# Build WASM module (release)
build-release:
	@echo "Building WASM (release)..."
	wasm-pack build --target web --release --out-dir pkg

# Default build (release)
build: build-release
	@echo "Build complete! Output in ./pkg/"

# Build with profiling enabled
build-profile:
	@echo "Building WASM with profiling..."
	wasm-pack build --target web --release --out-dir pkg -- --features profiling

# Rebuild what GitHub Pages serves: the engine in docs/pkg and its gzip
# copy, the SDK's session as the demos load it (docs/assets/quar-sdk.js),
# the demo pages from their sources in site/, the example copies, and the
# version tags that tie the pages to the files they load
site:
	@echo "Building the engine into docs/pkg..."
	sh scripts/build-engine.sh docs/pkg
	cd sdk && npm run build:site
	python3 scripts/build-site.py

# The pages alone, when only docs/, site/ or the SDK's session changed
pages:
	cd sdk && npm run build:site
	python3 scripts/build-site.py

# Build TypeScript SDK
build-sdk:
	@echo "Building TypeScript SDK..."
	cd sdk && npm run build

# Build everything
build-all: build build-sdk

# Run Rust tests
test:
	@echo "Running Rust tests..."
	cargo test

# Test the WASM package the demos load (docs/pkg) under Node
test-pkg:
	@echo "Testing the built WASM package..."
	node --test tests/wasm/engine.test.mjs

# Test the site in a headless browser (first time: cd tests/site && npm ci && npx playwright install chromium)
test-site:
	@echo "Testing the site in a headless browser..."
	cd tests/site && npx playwright test

# Test the plugin for Claude Code and Codex
test-skill:
	@echo "Testing the plugin..."
	node --test tests/skill/get-quar.test.mjs tests/skill/skill.test.mjs

# Run SDK tests
test-sdk:
	@echo "Running SDK tests..."
	cd sdk && npm test

# Run all tests
test-all: test test-pkg test-sdk test-skill

# Format code
fmt:
	@echo "Formatting Rust code..."
	cargo fmt

# Check formatting
fmt-check:
	@echo "Checking Rust formatting..."
	cargo fmt --check

# Run linter
lint:
	@echo "Running Clippy..."
	cargo clippy -- -D warnings

# Run SDK linter
lint-sdk:
	@echo "Running ESLint..."
	cd sdk && npm run lint

# Type check SDK
typecheck-sdk:
	@echo "Type checking SDK..."
	cd sdk && npm run typecheck

# Clean build artifacts
clean:
	@echo "Cleaning build artifacts..."
	cargo clean
	rm -rf pkg/
	rm -rf sdk/dist/
	rm -rf sdk/node_modules/

# Serve the site as it stands in docs/ (on a phone: python3 serve-https.py)
serve:
	@echo "Open http://localhost:8080/ in your browser"
	python3 -m http.server 8080 --directory docs

# Watch for changes and rebuild (requires cargo-watch)
watch:
	@which cargo-watch > /dev/null || cargo install cargo-watch
	cargo watch -s "wasm-pack build --target web --dev --out-dir pkg"

# Generate documentation
docs:
	@echo "Generating documentation..."
	cargo doc --no-deps --open

# Check binary size
size: build-release
	@echo "WASM binary size:"
	@ls -lh pkg/quar_engine_bg.wasm 2>/dev/null || echo "Build first with 'make build'"
	@echo ""
	@echo "Gzipped size:"
	@gzip -c pkg/quar_engine_bg.wasm 2>/dev/null | wc -c | awk '{printf "%.2f KB\n", $$1/1024}' || echo "Build first"

# What CI checks, but for the site's tests in the browser (make test-site)
ci: fmt-check lint test typecheck-sdk lint-sdk test-sdk test-pkg test-skill
	python3 scripts/build-site.py --check

# Help
help:
	@echo "QUAR Engine - Build Commands"
	@echo ""
	@echo "Setup:"
	@echo "  make setup        - Install dependencies and tools"
	@echo ""
	@echo "Build:"
	@echo "  make build        - Build release WASM (default)"
	@echo "  make build-dev    - Build development WASM"
	@echo "  make build-sdk    - Build TypeScript SDK"
	@echo "  make build-all    - Build WASM and SDK"
	@echo "  make site         - Build the engine, the SDK's bundles and the pages into docs/"
	@echo "  make pages        - The same without the engine"
	@echo ""
	@echo "Test:"
	@echo "  make test         - Run Rust unit tests"
	@echo "  make test-pkg     - Test the built engine in docs/pkg"
	@echo "  make test-site    - Test the site in a headless browser (over an hour)"
	@echo "  make test-skill   - Test the plugin"
	@echo "  make test-sdk     - Run SDK tests"
	@echo "  make test-all     - Run all of these but the site's"
	@echo ""
	@echo "Quality:"
	@echo "  make fmt          - Format code"
	@echo "  make lint         - Run linter"
	@echo "  make ci           - Run what CI checks, but for the site's tests"
	@echo ""
	@echo "Development:"
	@echo "  make serve        - Serve the site at http://localhost:8080/"
	@echo "  make watch        - Watch and rebuild"
	@echo "  make docs         - Generate documentation"
	@echo ""
	@echo "Other:"
	@echo "  make clean        - Remove build artifacts"
	@echo "  make size         - Show binary size"
	@echo "  make help         - Show this help"
