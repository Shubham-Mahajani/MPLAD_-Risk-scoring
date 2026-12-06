// Build-time constant. Only `REACT_APP_UI_PREVIEW=true npm start` enables the dev-only preview mode.
export const UI_PREVIEW = process.env.REACT_APP_UI_PREVIEW === "true";
