// Route inventory: lists EVERY route registered on the Express app (nested
// routers included) together with its middleware chain.
//
// Express 5 / router 2.x does not keep the mount path on a layer, so this
// module records it while the routes are being defined: import it BEFORE
// src/app.js (and before any route module), then call listRoutes(app).
import { createRequire } from "node:module";
import { ROOT } from "./harness.mjs";

const require = createRequire(ROOT + "/package.json");
// The same CJS instance express uses (server/node_modules/router)
const Router = require("router");

if (!Router.prototype.__inventoryPatched) {
  const origUse = Router.prototype.use;
  Router.prototype.use = function patchedUse(first, ...rest) {
    const before = this.stack.length;
    const out = origUse.call(this, first, ...rest);
    const mount = typeof first === "string" || first instanceof RegExp || Array.isArray(first) ? first : "/";
    for (let i = before; i < this.stack.length; i++) this.stack[i].__mount = mount;
    return out;
  };
  const origRoute = Router.prototype.route;
  Router.prototype.route = function patchedRoute(path) {
    const route = origRoute.call(this, path);
    const layer = this.stack[this.stack.length - 1];
    if (layer) layer.__mount = path;
    return route;
  };
  Router.prototype.__inventoryPatched = true;
}

const joinPath = (a, b) => {
  const s = `${a === "/" ? "" : a}${b === "/" ? "" : b}`;
  return s || "/";
};

/** Role check closure from role.middleware.js authorize(...roles) → its roles. */
const authorizeRoles = (fn) => {
  if (!/allowedRoles\.includes/.test(String(fn))) return null;
  return ["consumer", "worker", "admin"].filter((role) => {
    let allowed = false;
    fn({ user: { role } }, { status: () => ({ json: () => {} }) }, () => (allowed = true));
    return allowed;
  });
};

const describe = (fn) => {
  const roles = authorizeRoles(fn);
  if (roles) return `authorize(${roles.join(",")})`;
  if (typeof fn.resetKey === "function") return "rateLimit";
  return fn.name || "<anonymous>";
};

const matchesPrefix = (prefix, path) => prefix === "" || path === prefix || path.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);

/**
 * @returns {{method:string,path:string,chain:string[],auth:string,roles:string[]|null,rateLimited:boolean}[]}
 * auth: public | optional | protect (any logged-in role) | role (see roles)
 */
export const listRoutes = (app) => {
  const out = [];
  // middleware: [{ prefix, name }] – applies to later routes under prefix
  const walk = (stack, prefix, inherited) => {
    const middleware = [...inherited];
    for (const layer of stack) {
      const mount = layer.__mount ?? "/";
      if (layer.route) {
        const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
        const handlers = layer.route.stack.map((l) => describe(l.handle));
        const methods = Object.keys(layer.route.methods).filter((m) => layer.route.methods[m] && m !== "_all");
        for (const p of paths) {
          const full = joinPath(prefix, String(p));
          const chain = [...middleware.filter((m) => matchesPrefix(m.prefix, full)).map((m) => m.name), ...handlers];
          for (const method of methods) out.push(classify(method.toUpperCase(), full, chain));
        }
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack, joinPath(prefix, String(mount)), middleware);
      } else if (layer.handle) {
        const at = mount === "/" ? prefix : joinPath(prefix, String(mount));
        middleware.push({ prefix: at, name: describe(layer.handle) });
      }
    }
  };
  walk(app.router.stack, "", []);
  return out;
};

const classify = (method, path, chain) => {
  const roleEntry = chain.find((n) => n.startsWith("authorize("));
  const roles = roleEntry ? roleEntry.slice(10, -1).split(",") : null;
  let auth = "public";
  if (roles) auth = "role";
  else if (chain.includes("protect")) auth = "protect";
  else if (chain.includes("optionalAuth")) auth = "optional";
  return { method, path, chain, auth, roles, rateLimited: chain.includes("rateLimit") };
};
