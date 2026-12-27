// Inline chapter images are stored in the text as their own paragraph: [[gorsel:<uid>/<32 hex>]]
export const IMAGE_MARKER = /\[\[gorsel:[A-Za-z0-9_-]{1,128}\/[a-f0-9]{32}\]\]/g;
export const stripImageMarkers = (content: string) => content.replace(IMAGE_MARKER, " ");
export const chapterImagePrefix = (uid: string) => `chapter-images/${uid}/`;
