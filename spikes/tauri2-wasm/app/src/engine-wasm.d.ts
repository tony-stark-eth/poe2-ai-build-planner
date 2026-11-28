declare module "*/lua-web.js" { const createLua: (mod: Record<string, unknown>) => Promise<any>; export default createLua; }
declare module "*.lua?raw" { const s: string; export default s; }
declare module "*.xml?raw" { const s: string; export default s; }
