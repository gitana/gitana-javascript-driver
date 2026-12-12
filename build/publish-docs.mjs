/**
 * Publishes the API documentation to the code.cloudcms.com CDN.
 *
 * It is uploaded twice, once under the current version and once under "latest":
 *
 *     s3://code.cloudcms.com/gitana-javascript-driver/<version>/jsdoc/
 *     s3://code.cloudcms.com/gitana-javascript-driver/latest/jsdoc/
 *
 * and both paths are then invalidated in CloudFront.  This mirrors
 * cloudcms-javascript-driver's scripts/publish-docs.mjs.
 *
 * WHY THIS BUILDS THE DOCS ITSELF, TWICE
 *
 * clean-jsdoc-theme emits root-absolute URLs ("/<basePath>/_assets/styles.css"), so the path
 * the site is served at is baked in at build time by the "basePath" option.  The two targets
 * are served at different paths, which means one build cannot satisfy both: published under
 * <version>/ a "latest" build would pull its stylesheet, islands and search index from
 * latest/, and every link would navigate out of the versioned docs.  So each target gets its
 * own build, with its own basePath, into its own directory under dist/.
 *
 * That is also why this does not reuse dist/jsdoc from `npm run docs`: that one is built for
 * latest/ (see jsdoc.conf.json) and is what release.sh commits onto the release branch.
 *
 * FILES
 *
 * Uploaded without an ACL.  CloudFront reads code.cloudcms.com through an origin access
 * control granted by the bucket policy, so the objects do not need to be public themselves -
 * and with the bucket's ACLs disabled, an upload that sets one fails.
 *
 * CREDENTIALS
 *
 * Uploads go through the AWS CLI, using whatever credentials it resolves.  With AWS SSO:
 *
 *     export AWS_PROFILE=<profile>
 *     aws sso login
 *     npm run docs:publish
 *
 * The credentials are checked before anything is built or uploaded, so an expired SSO session
 * fails immediately rather than after two doc builds.
 *
 * SETTINGS
 *
 *     CLOUDCMS_CDN_BUCKET             the bucket (defaults to code.cloudcms.com)
 *     CLOUDCMS_CDN_DISTRIBUTION_ID    the CloudFront distribution to invalidate (defaults to
 *                                     E1QJ0Z2YA8RCEN, the one in front of code.cloudcms.com)
 *
 * These can also come from ../settings/__aws.json, the same file build/publish.mjs reads.  Its
 * static "key" and "secret" are used only when AWS_PROFILE isn't set, so they never override an
 * SSO login:
 *
 *     {
 *         "key": "...", "secret": "...", "region": "...", "bucket": "...",
 *         "cloudfrontDistributionIds": { "gitana-javascript-driver": "..." }
 *     }
 *
 * Usage: node build/publish-docs.mjs [--dry-run]
 */

import { readFile, writeFile, rm, access } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const NAME = "gitana-javascript-driver";
const DEFAULT_BUCKET = "code.cloudcms.com";
const DEFAULT_DISTRIBUTION_ID = "E1QJ0Z2YA8RCEN";   // the CloudFront distribution in front of code.cloudcms.com

const buildDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(buildDir, "..");
const configPath = path.join(rootDir, "jsdoc.conf.json");
const settingsPath = path.resolve(rootDir, "..", "settings", "__aws.json");

const dryRun = process.argv.includes("--dry-run");
const profile = process.env.AWS_PROFILE || null;

var readSettings = async function()
{
    try
    {
        return JSON.parse(await readFile(settingsPath, "utf8"));
    }
    catch (e)
    {
        return {};
    }
};

var run = function(command, args, env)
{
    console.log((dryRun ? "[dry run] " : "") + command + " " + args.join(" "));

    if (dryRun)
    {
        return;
    }

    var result = spawnSync(command, args, { "stdio": "inherit", "env": env, "cwd": rootDir });

    if (result.error)
    {
        throw new Error("failed to run " + command + " - is it installed? " + result.error.message);
    }
    if (result.status !== 0)
    {
        throw new Error(command + " " + args.slice(0, 2).join(" ") + " exited with code " + result.status);
    }
};

const pkg = JSON.parse(await readFile(path.join(rootDir, "package.json"), "utf8"));
const settings = await readSettings();

const bucket = process.env.CLOUDCMS_CDN_BUCKET || settings.bucket || DEFAULT_BUCKET;
const distributionId = process.env.CLOUDCMS_CDN_DISTRIBUTION_ID
    || (settings.cloudfrontDistributionIds || {})[NAME]
    || DEFAULT_DISTRIBUTION_ID;

const env = Object.assign({}, process.env);
if (profile)
{
    // a named (for example, SSO) profile: let the CLI resolve it.  Static keys in the
    // environment would take precedence over the profile, so drop them.
    delete env.AWS_ACCESS_KEY_ID;
    delete env.AWS_SECRET_ACCESS_KEY;
    delete env.AWS_SESSION_TOKEN;
}
else
{
    // no profile: fall back to static keys from the settings file, if it has them
    if (settings.key) env.AWS_ACCESS_KEY_ID = settings.key;
    if (settings.secret) env.AWS_SECRET_ACCESS_KEY = settings.secret;
}
if (settings.region && !env.AWS_DEFAULT_REGION && !env.AWS_REGION) env.AWS_DEFAULT_REGION = settings.region;

// returns the caller ARN if the credentials work, otherwise null
var whoAmI = function()
{
    var result = spawnSync("aws", ["sts", "get-caller-identity", "--query", "Arn", "--output", "text"],
        { "env": env, "encoding": "utf8" });

    if (result.error)
    {
        throw new Error("failed to run the aws CLI - is it installed? " + result.error.message);
    }

    return (result.status === 0) ? result.stdout.trim() : null;
};

// check the credentials up front - before spending time on the doc builds
if (!dryRun)
{
    var identity = whoAmI();

    if (!identity)
    {
        console.error("no working AWS credentials" + (profile ? " for profile " + profile : "") + ". If you use AWS SSO, sign in first:");
        console.error("");
        if (!profile)
        {
            console.error("    export AWS_PROFILE=<profile>");
        }
        console.error("    aws sso login");
        console.error("    npm run docs:publish");
        process.exit(1);
    }

    console.log("using AWS identity " + identity + (profile ? " (profile " + profile + ")" : ""));
}

console.log("publishing the " + pkg.name + " " + pkg.version + " API docs to s3://" + bucket + "/" + NAME);

// builds the docs for one target, into its own directory, with the basePath that target is
// served at.  Returns the directory.
var buildDocs = async function(target)
{
    var destination = path.join(rootDir, "dist", "jsdoc-" + target);
    var basePath = "/" + NAME + "/" + target + "/jsdoc";
    var config = JSON.parse(await readFile(configPath, "utf8"));
    var configFile = path.join(rootDir, "dist", "jsdoc.conf." + target + ".json");

    config.opts.destination = destination;
    config.opts.basePath = basePath;

    console.log("");
    console.log((dryRun ? "[dry run] " : "") + "building the docs for " + target + " (basePath " + basePath + ")");

    // a dry run writes nothing, so it does not clobber a build already sitting in dist/
    if (!dryRun)
    {
        await rm(destination, { "recursive": true, "force": true });
        await writeFile(configFile, JSON.stringify(config, null, 4));

        try
        {
            run("npx", ["jsdoc", "-c", configFile], env);
        }
        finally
        {
            await rm(configFile, { "force": true });
        }
    }

    // syncing an incomplete build with --delete would wipe what is already published
    if (!dryRun)
    {
        try
        {
            await access(path.join(destination, "index.html"));
        }
        catch (e)
        {
            throw new Error("the docs build for " + target + " produced no index.html in " + destination);
        }
    }

    return destination;
};

// --delete removes pages that no longer exist; it only touches the jsdoc/ folder of each target
const targets = [pkg.version, "latest"];

for (const target of targets)
{
    var destination = await buildDocs(target);

    run("aws", ["s3", "sync", destination, "s3://" + bucket + "/" + NAME + "/" + target + "/jsdoc", "--delete"], env);
}

if (distributionId)
{
    console.log("");
    run("aws", [
        "cloudfront", "create-invalidation",
        "--distribution-id", distributionId,
        "--paths", ...targets.map(target => "/" + NAME + "/" + target + "/jsdoc/*")
    ], env);
}
else
{
    console.log("no CloudFront distribution configured - skipping invalidation (set CLOUDCMS_CDN_DISTRIBUTION_ID)");
}

// the per-target builds are scratch - keep them only when something went wrong, so a failed
// run can be inspected.  release.sh also wipes dist entirely at teardown.
if (!dryRun)
{
    for (const target of targets)
    {
        await rm(path.join(rootDir, "dist", "jsdoc-" + target), { "recursive": true, "force": true });
    }
}

console.log(dryRun ? "dry run complete - nothing was uploaded" : "done");
