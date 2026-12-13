// Atlassian Document Format: how Jira Cloud keeps rich text (descriptions, comments). The server narrows what Jira
// sends to this shape (primitive attributes only), and the page draws it with its own elements, never as HTML.

export type AdfAttrs = Record<string, string | number | boolean | null>;

export interface AdfMark {
  type: string;
  attrs?: AdfAttrs;
}

export interface Adf {
  type: string;
  text?: string;
  attrs?: AdfAttrs;
  marks?: AdfMark[];
  content?: Adf[];
}
