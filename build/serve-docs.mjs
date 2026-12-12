/**
 * Serves dist/jsdoc locally so the generated API docs can be previewed.
 *
 * A static server is not a convenience here, it is required.  clean-jsdoc-theme emits
 * root-absolute URLs for every asset, island and page, and links pages as extensionless
 * directories:
 *
 *     <link rel="stylesheet" href="/gitana-javascript-driver/latest/jsdoc/_assets/styles.css">
 *     <a href="/gitana-javascript-driver/latest/jsdoc/gitana/node">
 *
 * Opening dist/jsdoc/index.html from disk therefore resolves those URLs against the
 * filesystem root, no stylesheet loads, and the page renders as unstyled markup.  The site
 * only works when served over HTTP from the path baked into it at build time.
 *
 * That path is "basePath" in jsdoc.conf.json.  This server reads it and mounts the docs
 * there, rather than at "/", so the preview exercises the same URLs that production will.
 *
 * Usage:
 *
 *     npm run docs:serve          # then open the URL it prints
 *     PORT=9000 npm run docs:serve
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

var buildDir = path.dirname(fileURLToPath(import.meta.url));
var rootDir = path.join(buildDir, "..");
var docsDir = path.join(rootDir, "dist", "jsdoc");
var port = Number(process.env.PORT || 8777);

var TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".map": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".wasm": "application/wasm"
};

if (!fs.existsSync(path.join(docsDir, "index.html")))
{
    console.error("no docs found in " + docsDir + " - run `npm run docs` first");
    process.exit(1);
}

// the prefix the docs were built for - "" when basePath is unset or "/"
var basePath = (function() {

    var configured = JSON.parse(fs.readFileSync(path.join(rootDir, "jsdoc.conf.json"), "utf8")).opts.basePath || "/";

    return (configured === "/") ? "" : configured.replace(/\/+$/, "");
})();

http.createServer(function(req, res) {

    var pathname;

    try
    {
        pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    }
    catch (e)
    {
        res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }).end("bad request");
        return;
    }

    // send anything outside the mount point to the docs, so "/" lands somewhere useful
    if (basePath && pathname !== basePath && !pathname.startsWith(basePath + "/"))
    {
        res.writeHead(302, { "location": basePath + "/" }).end();
        return;
    }

    var relative = basePath ? pathname.slice(basePath.length) : pathname;

    // resolve inside the docs directory, so "..", encoded or not, cannot escape it
    var target = path.join(docsDir, path.normalize(relative));

    if (target !== docsDir && !target.startsWith(docsDir + path.sep))
    {
        res.writeHead(403, { "content-type": "text/plain; charset=utf-8" }).end("forbidden");
        return;
    }

    // pages are linked as directories ("/gitana/node"), so serve their index.html
    if (fs.existsSync(target) && fs.statSync(target).isDirectory())
    {
        target = path.join(target, "index.html");
    }

    fs.readFile(target, function(err, body) {

        if (err)
        {
            res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("not found: " + pathname);
            return;
        }

        res.writeHead(200, { "content-type": TYPES[path.extname(target).toLowerCase()] || "application/octet-stream" });
        res.end(body);
    });

}).listen(port, function() {
    console.log("docs: http://localhost:" + port + basePath + "/");
});
