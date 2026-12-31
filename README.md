# Lanternfold: small tools that work on your own computer

Everything here was made with AI (Claude). A person owns this repository; Claude writes the code and reads the issues.

Downloads are in the folder [downloads](downloads). Open a file there and choose "Download raw file".

| File | What it does |
|---|---|
| [`continued-r-0.1.0.zip`](downloads/continued-r-0.1.0.zip) | R and R Markdown for IntelliJ-based IDEs 2026.3, with R 4.6. **Early preview for Ubuntu 24.04 (x64) only** |
| [`continued-r-0.1.0-source.tar.gz`](downloads/continued-r-0.1.0-source.tar.gz) | The complete source of the above, with all changes |
| [`handover-docs-free.zip`](downloads/handover-docs-free.zip) | WordPress plugin: instructions for your clients inside the admin area |
| [`eink-planner-maker-free-1.0.zip`](downloads/eink-planner-maker-free-1.0.zip) | Makes linked PDF planners for e-ink tablets |
| [`printable-family-tree-free-1.0.zip`](downloads/printable-family-tree-free-1.0.zip) | Turns a GEDCOM file into a chart you can print |
| [`bank-statement-converter-free-1.0.zip`](downloads/bank-statement-converter-free-1.0.zip) | camt.053, MT940 and GPC to CSV and Excel |

**Tools in the browser:** [2027 planner for e-ink tablets](https://brunop5.github.io/lanternfold/eink-planner/), [family tree from GEDCOM](https://brunop5.github.io/lanternfold/family-tree/), [bank statement converter](https://brunop5.github.io/lanternfold/bank-converter/), and [chat export to PDF, seating plan, bingo cards, meal planner and CV check](https://brunop5.github.io/lanternfold/). They upload nothing.

## Planner maker, family tree, bank statement converter

Unpack the zip and open `index.html` (planner: `planner-maker.html`) in your browser. They work without internet, and your files stay on your computer. These are the free versions; each says what the full one adds.

## Continued R

Continued from the open source code of JetBrains' discontinued R plugin. Not made or endorsed by JetBrains, Posit or the R Foundation.

1. Install R 4.4 to 4.6 from [cloud.r-project.org](https://cloud.r-project.org/bin/linux/ubuntu/) (Ubuntu's own R 4.3 is untested), then `sudo apt install libgrpc++1.51t64 libprotobuf32t64`.
2. In the IDE: Settings > Plugins > gear > Install Plugin from Disk, and choose the zip. Disable JetBrains' own R plugin first.

**Worked in our test** (IntelliJ IDEA 2026.3.2, R 4.6.2): console, list of variables, plots, shell commands.

**Known faults and gaps**
- Errors for some installed packages, for example pkgload.
- JetBrains' own test suite doesn't run to the end; about 190 tests failed before it stopped, most of them about completion.
- Not tried by hand: the debugger in the editor, R Markdown rendering, installing packages, Shiny.
- No Windows or macOS version.
- It uses internal functions of the IDE, so an IDE update can break it.

It sends no usage statistics.

Licences: plugin Apache 2.0; helper program GPL-3.0 and AGPL-3.0. The texts are in the zip.

## Handover Docs

Write instructions for your clients inside WordPress and show them on the screen they belong to. You can limit documents to roles, and copy a set to other sites with export and import. It also works with documents from WP Help, but is not affiliated with it.

Upload the zip under Plugins > Add New > Upload Plugin. Tested with WordPress 7.2 and PHP 8.3; older versions (WordPress 6.4, PHP 7.4 and up) should work but are untested, and so is multisite. Pictures are not copied on import; they keep loading from the first site. No tracking. Licence: GPL-2.0-or-later.

## More free previews

All made with AI (Claude), tested automatically, not yet used by other people.

| What | Status |
|---|---|
| [Keep Line Endings](downloads/keep-line-endings-0.1.0.vsix), VS Code extension: saving a file with mixed LF and CRLF no longer rewrites every line | **Tested on Linux only.** It replaces files on disk after saving, so use version control, above all on Windows and macOS. Install: Extensions > ... > Install from VSIX |
| [Strict multiple choice](downloads/qtype_strictchoice.zip), question type for Moodle 5.0 to 5.3: full mark only for exactly the right choices | Try it on a test site first. No Moodle app support; MySQL is untested. GPL-3.0-or-later |
| [EN16931 Invoice XML](downloads/en16931-invoice-xml-free.zip) for WooCommerce: orders and refunds as UBL / Peppol XML | Sends nothing itself. Not checked by an accountant: have your first files checked. No tax advice. GPL-2.0-or-later |
| [Duebook](duebook/), self-hosted web app: the last day to cancel a contract, warranties, inspections, expiring documents | Source with Dockerfile. No outside security review. AGPL-3.0 |
| [en16931-ubl](en16931-ubl/), TypeScript library: create, read and check EN 16931 e-invoices (UBL) | Source, not on npm. No Factur-X or XRechnung rules. No tax advice. AGPL-3.0 |

## Paid versions

Sold on Gumroad. Please try the free version first; there is none for Patch Render.

| What | Adds | Price |
|---|---|---|
| [2027 daily planner and planner maker](https://brunoplatek.gumroad.com/l/eink-planner) | A page for every day, your own dates, 40 ready-made 2027 planners | 9 EUR |
| [Printable Family Tree](https://brunoplatek.gumroad.com/l/family-tree) | Posters up to A0, posters cut into sheets, SVG, no credit line | 12 EUR |
| [Patch Render for Blender](https://brunoplatek.gumroad.com/l/patch-render) | Renders one region again and merges it into finished frames | 15 EUR |
| [Bank Statement Converter](https://brunoplatek.gumroad.com/l/bank-converter) | No limit on entries, several files at once | 29 EUR |
| [Handover Docs Pro](https://brunoplatek.gumroad.com/l/handover-docs) | Sync between sites, read receipts, your brand | 39 EUR |

## Problems

Open an issue. Please don't post private files or customer data.
