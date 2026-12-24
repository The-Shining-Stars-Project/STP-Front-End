// Turns a report's blocks into a PDF in the browser. pdfmake and its font are about 2 MB, so they
// load only when someone makes a report. It is a devDependency on purpose: the build puts it in the
// page's own files, and the server never needs it.

import type { Content, ContentTable, TDocumentDefinitions } from "pdfmake/interfaces";
import { programTint } from "./programColor";
import { staysOnOneLine, type Block, type ReportDoc } from "./starReport";

const INK = "#2b2a26";
const MUTED = "#6b6960";
const RULE = "#d9d6cc";
const PAGE_WIDTH = 612 - 2 * 44;

function load() {
  return Promise.all([import("pdfmake/build/pdfmake"), import("pdfmake/build/vfs_fonts")]).then(([lib, fonts]) => {
    const pdfMake = ("default" in lib ? lib.default : lib) as typeof import("pdfmake/build/pdfmake");
    pdfMake.addVirtualFileSystem(("default" in fonts ? fonts.default : fonts) as Parameters<typeof pdfMake.addVirtualFileSystem>[0]);
    return pdfMake;
  });
}
let loaded: ReturnType<typeof load> | null = null;

export async function makeReportPdf(doc: ReportDoc): Promise<Blob> {
  loaded ??= load();
  try {
    const pdfMake = await loaded;
    return await pdfMake.createPdf(definition(doc)).getBlob();
  } catch (err) {
    // A failed download of the library (a deploy, a dropped connection) must not stick.
    loaded = null;
    throw err;
  }
}

function definition(doc: ReportDoc): TDocumentDefinitions {
  return {
    info: { title: `${doc.title}: ${doc.name}`, author: doc.org },
    pageSize: "LETTER",
    pageMargins: [44, 44, 44, 52],
    defaultStyle: { font: "Roboto", fontSize: 9.5, color: INK, lineHeight: 1.2 },
    content: [
      { text: doc.org, fontSize: 9.5, color: MUTED },
      { text: doc.title, fontSize: 18, bold: true, margin: [0, 2, 0, 0] },
      { text: doc.name, fontSize: 13, margin: [0, 2, 0, 10] },
      ...doc.blocks.map(draw),
    ],
    footer: (page, pages) => ({
      margin: [44, 16, 44, 0], fontSize: 8, color: MUTED,
      columns: [{ text: `${doc.name}, ${doc.title}` }, { text: `Page ${page} of ${pages}`, alignment: "right", width: 70 }],
    }),
    // A heading with nothing under it but its own line, or another heading, moves to the next page.
    pageBreakBefore: (node, nodes) => node.headlineLevel === 1
      && nodes.getFollowingNodesOnPage().every((n) => n.canvas !== undefined || n.headlineLevel === 1),
  };
}

/** A link has no spaces to break at, and one long one pushed the columns after it off the page. */
const breakable = (text: string) => text.replace(/\S{30,}/gu, (word) => word.replace(/.{20}/gu, "$&\u200B"));

function draw(b: Block): Content {
  switch (b.kind) {
    case "section":
      return {
        stack: [
          { text: b.text, fontSize: 13, bold: true, margin: [0, 14, 0, 3], headlineLevel: 1 },
          { canvas: [{ type: "line", x1: 0, y1: 0, x2: PAGE_WIDTH, y2: 0, lineWidth: 1.5, lineColor: b.color ? programTint(b.color).accent : RULE }], margin: [0, 0, 0, 6] },
        ],
      };
    case "heading":
      return { text: b.text, bold: true, margin: [0, 8, 0, 3], headlineLevel: 1 };
    case "text":
      return { text: b.text, margin: [0, 0, 0, 5], ...(b.muted ? { color: MUTED } : {}) };
    case "facts":
      return {
        margin: [0, 0, 0, 6],
        layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 8, paddingTop: () => 1.5, paddingBottom: () => 1.5 },
        table: { widths: [104, "*"], body: b.rows.map(([k, v]) => [{ text: k, color: MUTED }, { text: breakable(v) }]) },
      };
    case "table":
      return table(b);
  }
}

function table(b: Extract<Block, { kind: "table" }>): ContentTable {
  // A row stays on one page unless it holds so much text that it might not fit on one.
  const short = b.rows.every((r) => r.every((c) => c.length < 500));
  const cell = (text: string, i: number) => ({ text: breakable(text), ...(staysOnOneLine(b, text, i) ? { noWrap: true } : {}) });
  return {
    margin: [0, 0, 0, 8], fontSize: 8.5,
    layout: {
      hLineWidth: (i) => (i === 0 ? 0 : 0.5), vLineWidth: () => 0, hLineColor: () => RULE,
      paddingLeft: (i) => (i === 0 ? 0 : 5), paddingRight: () => 5, paddingTop: () => 2.5, paddingBottom: () => 2.5,
    },
    table: {
      headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: short,
      widths: b.head.map((_, i) => (b.wide.includes(i) ? "*" : "auto")),
      body: [b.head.map((h, i) => ({ ...cell(h, i), color: MUTED })), ...b.rows.map((r) => r.map(cell))],
    },
  };
}
