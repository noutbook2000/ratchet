/** World units for a whole 1.00, and for one tooth: a hundredth. Kept apart, so that pages can use them before the 3D part is there. */
export const SCALE = 25;
export const TOOTH = SCALE / 100;
export const heightOf = (value: number) => (value - 1) * SCALE;
