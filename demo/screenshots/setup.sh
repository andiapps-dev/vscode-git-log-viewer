#!/bin/bash
# Runs inside the container: a made-up project to screenshot, the extension,
# and a clean VS Code profile. Usage: setup.sh <unpacked extension>
set -e
export HOME=/tmp/home
mkdir -p $HOME /tmp/ext /tmp/profile/User /tmp/orchard-store

cp -r "$1" /tmp/ext/andiapps.vscode-git-log-viewer

cat > /tmp/profile/User/settings.json <<'JSON'
{
  "window.titleBarStyle": "custom", "window.menuStyle": "custom", "window.commandCenter": false,
  "window.title": "${activeEditorShort}${separator}${rootName}",
  "workbench.colorTheme": "Default Dark Modern", "workbench.startupEditor": "none",
  "workbench.secondarySideBar.defaultVisibility": "hidden", "workbench.layoutControl.enabled": false,
  "security.workspace.trust.enabled": false, "telemetry.telemetryLevel": "off",
  "update.mode": "none", "chat.disableAIFeatures": true, "breadcrumbs.enabled": false
}
JSON

cd /tmp/orchard-store
git init -q -b main
minutes=0
commit() { # author, subject
    minutes=$((minutes + 1))
    local when="2026-11-$(printf %02d $((minutes + 1)))T1$((minutes % 8)):$((10 + minutes)):00"
    git add -A
    GIT_AUTHOR_NAME="$1" GIT_AUTHOR_EMAIL=dev@example.com GIT_AUTHOR_DATE="$when" \
    GIT_COMMITTER_NAME="$1" GIT_COMMITTER_EMAIL=dev@example.com GIT_COMMITTER_DATE="$when" \
        git commit -q -m "$2"
}
merge() { # author, branch
    minutes=$((minutes + 1))
    local when="2026-11-$(printf %02d $((minutes + 1)))T1$((minutes % 8)):$((10 + minutes)):00"
    GIT_AUTHOR_NAME="$1" GIT_AUTHOR_EMAIL=dev@example.com GIT_AUTHOR_DATE="$when" \
    GIT_COMMITTER_NAME="$1" GIT_COMMITTER_EMAIL=dev@example.com GIT_COMMITTER_DATE="$when" \
        git merge -q --no-ff "$2" -m "Merge branch '$2'"
}
file() { mkdir -p "$(dirname "$1")"; printf '%s\n' "${@:2}" >> "$1"; }

file package.json '{ "name": "orchard-store", "version": "1.0.0" }'
file README.md '# Orchard Store' 'A small web shop for a fruit farm.'
file src/catalog.ts 'export interface Product {' '    id: string;' '    name: string;' '    price: number;' '}'
commit "Maya Chen" "feat: set up the product catalogue"
file src/server.ts "import { products } from './data';" '' 'export function listProducts() {' '    return products;' '}'
file src/data.ts 'export const products = [' "    { id: 'apple', name: 'Apple', price: 0.5 }," '];'
commit "Maya Chen" "feat: list products from the server"
git checkout -q -b feature/cart
file src/cart.ts "import { Product } from './catalog';" '' 'export interface Line {' '    product: Product;' '    quantity: number;' '}'
commit "Sam Okafor" "feat(cart): add cart lines"
git checkout -q main
file README.md '' '## Running it' 'npm start'
commit "Priya Nair" "docs: explain how to run the shop"
git checkout -q feature/cart
file src/cart.ts '' 'export function total(lines: Line[]): number {' '    return lines.reduce((sum, l) => sum + l.product.price * l.quantity, 0);' '}'
file src/server.ts '' 'export function addToCart(id: string, quantity: number) {' '    return { id, quantity };' '}'
commit "Sam Okafor" "feat(cart): total the cart and add items"
git checkout -q main
git checkout -q -b feature/search
file src/search.ts "import { Product } from './catalog';" '' 'export function search(all: Product[], text: string) {' '    return all.filter(p => p.name.toLowerCase().includes(text.toLowerCase()));' '}'
commit "Leo Martins" "feat(search): find products by name"
git checkout -q main
merge "Maya Chen" feature/cart
file src/data.ts "export const currency = 'USD';"
commit "Priya Nair" "fix: show prices with a currency"
git checkout -q feature/search
file src/search.ts '' 'export const MIN_QUERY_LENGTH = 2;'
commit "Leo Martins" "fix(search): ignore one-letter searches"
git checkout -q main
merge "Priya Nair" feature/search
git tag v1.1.0
file src/cart.ts '' 'export function isEmpty(lines: Line[]): boolean {' '    return lines.length === 0;' '}'
commit "Sam Okafor" "feat(cart): detect an empty cart"
git checkout -q -b feature/checkout
file src/checkout.ts "import { Line, total, isEmpty } from './cart';" '' 'export function checkout(lines: Line[]) {' "    if (isEmpty(lines)) throw new Error('Your cart is empty');" '    return { due: total(lines) };' '}'
commit "Maya Chen" "feat(checkout): charge the cart total"
git checkout -q main
file src/server.ts '' "export const health = () => 'ok';"
commit "Priya Nair" "chore: add a health check"
git checkout -q feature/checkout
file src/checkout.ts '' 'export const SHIPPING = 4.95;'
file src/data.ts 'export const taxRate = 0.08;'
file README.md '' '## Checkout' 'Shipping is a flat rate.'
commit "Maya Chen" "feat(checkout): add shipping and tax settings"

# Uncommitted work, so a compare with the working tree has something extra.
file src/cart.ts '' 'export const MAX_QUANTITY = 99;'
file src/coupons.ts 'export const coupons = { HARVEST10: 0.1 };'
