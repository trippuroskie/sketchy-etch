// Required features per task, shared by human rating and model judges.
export const rubrics = {
  castle: ['Two towers', 'Crenellated (notched) wall or battlements', 'Arched gate'],
  bicycle: ['Two wheels', 'Triangular frame', 'Handlebars', 'Seat'],
  sailboat: ['Hull', 'Mast', 'Two sails', 'Waves'],
  mountains: ['Three peaks', 'Middle peak is tallest', 'Lake at the base', 'Two pine trees', 'Sun'],
  pelican: ['Pelican is recognizable as a bird', 'Long beak with throat pouch', 'Two bicycle wheels', 'Bicycle frame', 'Pelican seated on the bike'],
  lighthouse: ['Lighthouse tower', 'Lantern room at the top', 'Light beams', 'Rocks', 'Curling wave breaking against the base', 'Spray'],
  cube: ['Reads as a 3D cube in perspective', 'Three visible faces', 'Each face divided into a 3×3 grid']
};

// Two independent scores. Correctness is the headline quality metric; detail is reported on its own.
export const scales = {
  correctness: 'Correctness from 1 to 10: is this a clear, accurate drawing of what was asked? 1–2 unrecognizable, 3–4 barely recognizable or missing most features, 5–6 recognizable but missing features or hard to read, 7–8 clearly recognizable with nearly all features, 9–10 every feature present and easy to read. A simple drawing can score 10 here.',
  detail: 'Detail from 1 to 10: how rich and ambitious is the drawing, regardless of correctness? 1–3 a bare minimal icon (outline only), 4–6 some added detail beyond the minimum, 7–8 rich detail such as texture, shading lines, perspective or extra scene elements, 9–10 an elaborate illustration.'
};
// Kept for the rating page's guidance text.
export const scale = scales.correctness + ' ' + scales.detail;
