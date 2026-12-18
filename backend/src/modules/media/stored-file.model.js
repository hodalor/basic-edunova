const mongoose = require('mongoose');

const storedFileSchema = new mongoose.Schema(
  {
    bucket: { type: String, required: true },
    objectPath: { type: String, required: true, index: true },
    url: { type: String, required: true },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    folder: { type: String, default: 'uploads' },
    visibility: { type: String, enum: ['public', 'private'], default: 'private' },
  },
  { timestamps: true }
);

module.exports = mongoose.models.StoredFile || mongoose.model('StoredFile', storedFileSchema);
