import test from 'node:test';
import assert from 'node:assert/strict';
import {
  splitStoryIntoAiryParagraphs,
  formatStoryHtmlWithAiryBreaks,
} from './storyParagraphFormatter';

test('splits mixed narration and dialogue into separate standalone paragraphs like testimony.treeiq.biz', () => {
  const input =
    'But it was the picture frame near Ryan\'s shoe that made her put both hands over her mouth. Her father\'s picture. Ryan had broken it. "He knew," she whispered. Dominic remained beside the bedroom door instead of approaching the bed. "Knew what?" "That I would be looking for that first."';

  const paras = splitStoryIntoAiryParagraphs([input]);
  assert.deepEqual(paras, [
    "But it was the picture frame near Ryan's shoe that made her put both hands over her mouth.",
    "Her father's picture.",
    'Ryan had broken it.',
    '"He knew," she whispered.',
    'Dominic remained beside the bedroom door instead of approaching the bed.',
    '"Knew what?"',
    '"That I would be looking for that first."',
  ]);
});

test('keeps split same-speaker dialogue intact and protects abbreviations like Mrs. and a.m.', () => {
  const input =
    'At 4 a.m. Mrs. Alvarez entered the kitchen. "I\'m a nurse," she said. "I should have known better." Amanda could not answer.';

  const paras = splitStoryIntoAiryParagraphs([input]);
  assert.deepEqual(paras, [
    'At 4 a.m. Mrs. Alvarez entered the kitchen.',
    '"I\'m a nurse," she said. "I should have known better."',
    'Amanda could not answer.',
  ]);
});

test('handles Vietnamese narration, beats, and dialogue cleanly', () => {
  const input =
    'Căn phòng bỗng chốc im lặng đến nghẹt thở. Cô dừng lại. "Anh thật sự định bỏ đi sao?" cô khẽ hỏi. Ánh mắt anh lạnh băng.';

  const paras = splitStoryIntoAiryParagraphs([input]);
  assert.deepEqual(paras, [
    'Căn phòng bỗng chốc im lặng đến nghẹt thở.',
    'Cô dừng lại.',
    '"Anh thật sự định bỏ đi sao?" cô khẽ hỏi.',
    'Ánh mắt anh lạnh băng.',
  ]);
});

test('formatStoryHtmlWithAiryBreaks formats dense HTML paragraphs while preserving headings and scene dividers', () => {
  const rawHtml =
    '<h2>Chapter 1</h2>\n<p>Dominic looked at her. "Is that what you want?" "No." The word came out before she could stop it. She covered her face.</p>\n<p style="text-align:center;opacity:0.6;">* * *</p>';

  const formatted = formatStoryHtmlWithAiryBreaks(rawHtml);
  assert.ok(formatted.includes('<h2>Chapter 1</h2>'));
  assert.ok(formatted.includes('<p>Dominic looked at her.</p>\n\n<p>"Is that what you want?"</p>'));
  assert.ok(formatted.includes('<p>"No."</p>\n\n<p>The word came out before she could stop it.</p>'));
  assert.ok(formatted.includes('<p>She covered her face.</p>'));
  assert.ok(formatted.includes('<p style="text-align:center;opacity:0.6;">* * *</p>'));
});

test('formatStoryHtmlWithAiryBreaks converts plain text with newlines into clean <p> blocks', () => {
  const plain = 'She stood up.\n"Wait for me!"\nHe never looked back.';
  const formatted = formatStoryHtmlWithAiryBreaks(plain);
  assert.equal(
    formatted,
    '<p>She stood up.</p>\n\n<p>"Wait for me!"</p>\n\n<p>He never looked back.</p>'
  );
});

test('keeps comma-ended dialogue attached to capitalized speaker attribution with action clause', () => {
  const input =
    '"Julian, don\'t listen to a liar," Evelyn said quickly, stepping closer to reach for his arm. Julian pulled his arm away. "This wedding is over," Julian announced, his voice steady enough to carry across the entire hall.';
  const paras = splitStoryIntoAiryParagraphs([input]);
  assert.deepEqual(paras, [
    '"Julian, don\'t listen to a liar," Evelyn said quickly, stepping closer to reach for his arm.',
    'Julian pulled his arm away.',
    '"This wedding is over," Julian announced, his voice steady enough to carry across the entire hall.',
  ]);
});

