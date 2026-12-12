/**
 * CloudFront Function - rewrites extensionless URLs to the index.html behind them.
 *
 * Deployed as the CloudFront function "jsdoc-index", in the account that owns code.cloudcms.com,
 * attached on VIEWER REQUEST to a behavior matching /gitana-javascript-driver/* (scoping it there
 * rather than the default behavior keeps the other drivers on code.cloudcms.com unaffected).
 *
 * This file is the source of record.  Edit it here, then copy it into the function and publish -
 * the deployed copy is otherwise invisible, and a future 404 on a documentation page will look
 * like a build problem rather than a missing rewrite.
 *
 * WHY THIS EXISTS
 *
 * clean-jsdoc-theme writes every page as a directory with an index.html inside it, and links
 * pages without an extension:
 *
 *     dist/jsdoc/gitana/nodemap/index.html        on disk
 *     /gitana-javascript-driver/2.0.7/jsdoc/gitana/nodemap        in the HTML
 *
 * The theme has no option to change this - clean URLs are structural in v5.  CloudFront applies
 * a default root object only at the root of a distribution, so with an S3 REST origin every page
 * below the home page answers with NoSuchKey.  This function closes that gap.
 *
 * The alternative would be pointing the distribution at the S3 *website* endpoint, which resolves
 * directories itself - but website endpoints do not support origin access control and are HTTP-only
 * to the origin, so the bucket would have to be made public.  See build/publish-docs.mjs.
 *
 * Remember to invalidate after deploying: the 404s are cached.
 *
 * Written to ES5, so it runs on either CloudFront Functions runtime (1.0 or 2.0).
 */

function handler(event) {
    var request = event.request;
    var uri = request.uri;

    // "/..../jsdoc/" -> "/..../jsdoc/index.html"
    if (uri.charAt(uri.length - 1) === '/') {
        request.uri = uri + 'index.html';
        return request;
    }

    // "/..../jsdoc/gitana/nodemap" -> "/..../jsdoc/gitana/nodemap/index.html"
    //
    // a last segment containing a dot is a file (styles.a1b2.css, gitana.min.js) and is left
    // alone.  That also leaves "/gitana-javascript-driver/2.0.7" alone, since the version
    // contains dots - which is fine, it is not a page.
    var last = uri.substring(uri.lastIndexOf('/') + 1);
    if (last.indexOf('.') === -1) {
        request.uri = uri + '/index.html';
    }

    return request;
}
