(function(window)
{
    var Gitana = window.Gitana;

    /**
     * Node attachments are similar to binary attachments.  They're identical in structure except that they
     * additionally provide information about the original filename.
     */
    Gitana.NodeAttachment = Gitana.BinaryAttachment.extend(
    /** @lends Gitana.NodeAttachment.prototype */
    {
        /**
         * @constructs
         * @augments Gitana.BinaryAttachment
         *
         * @class Binary Attachment
         *
         * @param {Object} persistable gitana object
         * @param {Object} attachment
         */
        constructor: function(persistable, attachment)
        {
            this.base(persistable, attachment);
        },

        /**
         * Gets attachment file name
         * @returns {String} attachment file name
         */
        getFilename: function()
        {
            return this.filename;
        },

        /**
         * Transforms this attachment and stores the result in another attachment on the same node.
         *
         * The source attachment is left in place.  The server also writes a backup copy of the
         * source alongside it, named <code>_&lt;attachmentId&gt;_original</code>, so a node with one
         * attachment ends up with three once a transformation has run.
         *
         * Transformation is performed server side and requires image tooling to be available to the
         * API.  If it is not, the call fails with an HTTP 500.
         *
         * @public
         *
         * @chained attachment (this)
         *
         * @param {String} targetAttachmentId the attachment ID into which the transformed result should be stored
         * @param {String} targetMimetype the mimetype for the generated target attachment
         * @param {Boolean} overwrite whether to overwrite the target attachment if it already exists
         * @param {Object} config the transformation config
         * @param {Number} [config.width] width of the generated image, in pixels
         * @param {Number} [config.height] height of the generated image, in pixels
         * @param {Object} [config.crop] region of the source to crop to
         * @param {Number} [config.crop.x] left offset of the crop region, in pixels
         * @param {Number} [config.crop.y] top offset of the crop region, in pixels
         * @param {Number} [config.crop.width] width of the crop region, in pixels
         * @param {Number} [config.crop.height] height of the crop region, in pixels
         * @param {Object} [config.scale] scaling factors applied to the source
         * @param {Number} [config.scale.x] horizontal scaling factor
         * @param {Number} [config.scale.y] vertical scaling factor
         * @param {Number} [config.rotate] rotation to apply, in degrees
         * @param {Function} callback invoked with the server response once the transformation completes
         *
         * @example
         * // scale a 64x64 image down to a 32x32 thumbnail
         * node.attachment("original").transform("thumbnail", "image/png", true, {
         *     "width": 32,
         *     "height": 32
         * }, function(response) {
         *     // this = attachment
         * });
         */
        transform: function(targetAttachmentId, targetMimetype, overwrite, config, callback)
        {
            var self = this;

            var uriFunction = function()
            {
                return self.getUri() + "/transform";
            };

            var params = {};
            params.attachmentId = targetAttachmentId;
            params.mimetype = targetMimetype;
            params.overwrite = overwrite ? true : false;

            return this.chainPostResponse(null, uriFunction, params, config).then(function(response) {
                callback.call(this, response);
            });
        }

    });

})(window);
