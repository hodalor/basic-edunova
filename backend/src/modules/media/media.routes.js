const express = require('express');

const upload = require('../../shared/middleware/upload');
const { deleteSingle, getSignedUrl, getStored, uploadSingle } = require('./media.controller');

const router = express.Router();

router.post('/upload', upload.single('file'), uploadSingle);
router.delete('/upload', deleteSingle);
router.get('/files/:id', getStored);
router.get('/signed-url', getSignedUrl);

module.exports = router;
