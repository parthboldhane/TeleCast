import assert from 'node:assert/strict'
import test from 'node:test'
import { parseYouTubeVideoId } from '../src/youtube.js'

const VIDEO_ID = 'M7lc1UVf-VE'

test('parses supported YouTube watch, short, shorts, and embed URLs', () => {
  const supported = [
    `https://www.youtube.com/watch?v=${VIDEO_ID}&t=31s`,
    `https://youtu.be/${VIDEO_ID}?si=invite`,
    `https://youtube.com/shorts/${VIDEO_ID}`,
    `https://www.youtube.com/embed/${VIDEO_ID}?start=12`,
    `https://www.youtube-nocookie.com/embed/${VIDEO_ID}`,
  ]

  for (const url of supported) assert.equal(parseYouTubeVideoId(url), VIDEO_ID)
})

test('rejects malformed IDs, unsupported URL formats, and lookalike hosts', () => {
  const unsupported = [
    '',
    'not a URL',
    'https://youtube.com/watch?v=too-short',
    'https://youtube.com/playlist?list=PL1234567890',
    `https://youtube.com.evil.example/watch?v=${VIDEO_ID}`,
    `javascript://youtube.com/${VIDEO_ID}`,
    'https://youtu.be/',
  ]

  for (const url of unsupported) assert.equal(parseYouTubeVideoId(url), null)
})
