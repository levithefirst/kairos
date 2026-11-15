import { LINES } from "../../shared/lines.gen";
export { explorer } from "../../shared/chains";

export const REPO = "https://github.com/levithefirst/kairos";
export const REPO_REF = "main";
export const code = (k: keyof typeof LINES) => `${REPO}/blob/${REPO_REF}/${LINES[k].file}#L${LINES[k].line}`;
export const codeLabel = (k: keyof typeof LINES) => `${LINES[k].file.split("/").pop()}:${LINES[k].line}`;
export const doc = (p: string) => `${REPO}/blob/${REPO_REF}/${p}`;
