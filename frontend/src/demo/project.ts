/** The small project the web demo opens: a cat café's order counter. */
export const ROOT = '/demo/cat-cafe';

export const PROJECT: Record<string, string> = {
  'README.md': `# Cat café

A tiny project to try Purrsmith with. Everything lives in this browser tab.

- Open \`src/main.rs\`, or press the quick open shortcut and type a name.
- In the terminal, try \`node hello.js\`, \`ls\` or \`git status\`.
- Change a file and look at it in the Source Control view.
`,
  'hello.js': `const menu = [
  { drink: 'catnip latte', price: 4.5 },
  { drink: 'oat milk', price: 2.0 },
  { drink: 'tuna smoothie', price: 5.5 },
];

const total = menu.reduce((sum, item) => sum + item.price, 0);
for (const item of menu) console.log(\`\${item.drink}: \${item.price.toFixed(2)}\`);
console.log(\`all of it: \${total.toFixed(2)}\`);
`,
  'Cargo.toml': `[package]
name = "cat-cafe"
version = "0.1.0"
edition = "2024"
`,
  'src/main.rs': `/// One order at the counter.
#[derive(Debug)]
struct Order {
    cat: String,
    drink: &'static str,
    treats: u32,
}

impl Order {
    fn price(&self) -> u32 {
        450 + self.treats * 80
    }
}

fn main() {
    let orders = [
        Order { cat: "Miso".into(), drink: "catnip latte", treats: 2 },
        Order { cat: "Tofu".into(), drink: "oat milk", treats: 0 },
    ];
    for order in &orders {
        println!("{} pays {} cents for {}", order.cat, order.price(), order.drink);
    }
}
`,
  'web/index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Cat café</title>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <h1>Today at the counter</h1>
    <ul id="menu"></ul>
    <script type="module" src="app.ts"></script>
  </body>
</html>
`,
  'web/app.ts': `export interface Drink {
  name: string;
  cents: number;
}

const menu: Drink[] = [
  { name: 'catnip latte', cents: 450 },
  { name: 'tuna smoothie', cents: 550 },
];

export const format = (drink: Drink): string =>
  \`\${drink.name} \${(drink.cents / 100).toFixed(2)}\`;

const list = document.querySelector('#menu');
for (const drink of menu) {
  const item = document.createElement('li');
  item.textContent = format(drink);
  list?.append(item);
}
`,
  'web/styles.css': `:root {
  --ink: #3a1c52;
  --fur: #fbeaf7;
}

body {
  margin: 3rem auto;
  max-width: 34rem;
  color: var(--ink);
  background: var(--fur);
  font-family: system-ui, sans-serif;
}
`,
  'scripts/stats.py': `def average(cents: list[int]) -> float:
    return sum(cents) / len(cents)


if __name__ == "__main__":
    print(f"average order: {average([610, 450]):.0f} cents")
`,
  'package.json': `{
  "name": "cat-cafe",
  "private": true,
  "scripts": {
    "hello": "node hello.js"
  }
}
`,
  '.gitignore': '/target\n/node_modules\n',
};

/** An uncommitted change, so that the Source Control view has something to show. */
export const CHANGED: Record<string, string> = {
  'web/app.ts': PROJECT['web/app.ts']!.replace(
    "  { name: 'tuna smoothie', cents: 550 },\n",
    "  { name: 'tuna smoothie', cents: 550 },\n  { name: 'warm milk', cents: 300 },\n",
  ),
};
