const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\'': '&#39;',
};

/** For anything a person typed that goes into an email. */
export const escapeHtml = (text?: string) =>
  (text || '').replace(/[&<>"']/g, (c) => ENTITIES[c]);
