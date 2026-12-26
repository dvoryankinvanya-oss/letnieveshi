import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

interface Choice {
  text: string;
  next: string;
}

interface Scene {
  bg: string | null;
  character: string | null;
  name: string | null;
  text: string;
  next?: string;
  choices?: Choice[];
  fade?: boolean;
  effect?: string;
  isEnd?: boolean;
}

interface Chapter {
  id: string;
  title: string;
  scenes: Record<string, Scene>;
}

interface StoryData {
  startScene: string;
  titleBg: string;
  chapters: Chapter[];
}

function loadStoryFromHtml(): { html: string; story: StoryData } {
  const htmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const match = html.match(/const STORY\s*=\s*(\{[\s\S]*?\n\s*\});/);
  assert.ok(match, 'STORY object must exist at the top of <script> in index.html');
  const sandbox: { result?: StoryData } = {};
  vm.runInNewContext(`result = (${match[1]});`, sandbox);
  assert.ok(sandbox.result, 'STORY object must evaluate cleanly');
  return { html, story: sandbox.result };
}

function buildSceneIndex(story: StoryData): Record<string, Scene & { chapterId: string }> {
  const index: Record<string, Scene & { chapterId: string }> = {};
  for (const ch of story.chapters) {
    for (const [id, scene] of Object.entries(ch.scenes)) {
      assert.equal(index[id], undefined, `Duplicate scene id detected: ${id}`);
      index[id] = { ...scene, chapterId: ch.id };
    }
  }
  return index;
}

test('single HTML file includes Google pixel font, pixelated rendering, and localStorage persistence', () => {
  const { html } = loadStoryFromHtml();
  assert.match(html, /fonts\.googleapis\.com\/css2\?family=(Pixelify\+Sans|Press\+Start\+2P)/);
  assert.match(html, /image-rendering:\s*pixelated/);
  assert.match(html, /localStorage/);
  assert.doesNotMatch(html, /<script[^>]+src=/, 'Game must be fully self-contained inside one HTML file');
});

test('all STORY scenes have valid fields and zero broken transitions', () => {
  const { story } = loadStoryFromHtml();
  const scenes = buildSceneIndex(story);
  assert.ok(scenes[story.startScene], 'startScene must exist in STORY');

  for (const [id, scene] of Object.entries(scenes)) {
    assert.ok('bg' in scene, `Scene ${id} must define bg`);
    assert.ok('character' in scene, `Scene ${id} must define character`);
    assert.ok('name' in scene, `Scene ${id} must define name`);
    assert.equal(typeof scene.text, 'string', `Scene ${id} must have string text`);
    assert.ok(scene.text.length > 0, `Scene ${id} must have non-empty text`);

    const hasNext = typeof scene.next === 'string' && scene.next.length > 0;
    const hasChoices = Array.isArray(scene.choices) && scene.choices.length > 0;
    assert.ok(hasNext || hasChoices, `Scene ${id} must have either next or choices`);

    if (hasNext) {
      assert.ok(
        scene.next === '__RESTART__' || Boolean(scenes[scene.next!]),
        `Scene ${id} points to missing next scene: ${scene.next}`
      );
    }
    if (hasChoices) {
      for (const ch of scene.choices!) {
        assert.ok(ch.text.length > 0, `Choice in ${id} must have text`);
        assert.ok(
          ch.next === '__RESTART__' || Boolean(scenes[ch.next]),
          `Choice "${ch.text}" in ${id} points to missing scene: ${ch.next}`
        );
      }
    }
  }
});

test('Chapters 1 through 4 exact branching paths and endings work end-to-end', () => {
  const { story } = loadStoryFromHtml();
  const scenes = buildSceneIndex(story);

  // Chapter 1 intro flow up to the key choice
  let cur = scenes[story.startScene];
  assert.match(cur.text, /дайвинчика/);
  cur = scenes[cur.next!];
  assert.equal(cur.text, 'я не знаю, где искать');
  cur = scenes[cur.next!];
  assert.equal(cur.text, 'где среди домов в холоде');
  cur = scenes[cur.next!];
  assert.equal(cur.text, 'где горит твояя молодость');
  cur = scenes[cur.next!];
  assert.equal(cur.text, 'даров');
  assert.equal(cur.choices?.length, 2);

  // Branch 1: "го встр" -> blocked
  const badPath = scenes[cur.choices![0].next];
  assert.equal(badPath.text, 'го встр');
  const blockedScene = scenes[badPath.next!];
  assert.equal(blockedScene.effect, 'blocked');

  // Branch 2: "привет" -> introductions -> fade -> Chapter 2 prompt
  let good = scenes[cur.choices![1].next];
  assert.equal(good.text, 'тебя как зовут?');
  good = scenes[good.next!];
  assert.equal(good.text, 'Ксюша, а тебя?');
  good = scenes[good.next!];
  assert.equal(good.text, 'Ваня');
  good = scenes[good.next!];
  assert.equal(good.text, 'Продолжение следует...');

  const ch1Prompt = scenes[good.next!];
  assert.equal(ch1Prompt.fade, true);
  assert.equal(ch1Prompt.text, 'Перейти ко 2 главе?');

  // Quit confirmation -> Yes = broken heart, No = Chapter 2
  const quitConfirm = scenes[ch1Prompt.choices![0].next];
  assert.equal(quitConfirm.text, 'точно хочешь этого?;(');
  const brokenHeart = scenes[quitConfirm.choices![0].next];
  assert.equal(brokenHeart.effect, 'broken_heart');
  assert.equal(brokenHeart.isEnd, true);
  assert.equal(quitConfirm.choices![1].next, 'ch2_01');

  // Chapter 2 flow
  let ch2 = scenes[ch1Prompt.choices![1].next];
  assert.equal(ch2.chapterId, 'chapter_2');
  assert.match(ch2.text, /не общались где-то неделю/);
  ch2 = scenes[ch2.next!];
  assert.equal(ch2.effect, 'telegram_gift');
  assert.match(ch2.text, /50 звёзд/);
  ch2 = scenes[ch2.next!];
  assert.match(ch2.text, /Меня очень обрадовал этот подарочек/);

  const ch2Prompt = scenes[ch2.next!];
  assert.equal(ch2Prompt.fade, true);
  assert.equal(ch2Prompt.choices?.length, 2);
  assert.equal(scenes[ch2Prompt.choices![0].next].chapterId, 'chapter_3');
  assert.equal(scenes[ch2Prompt.choices![1].next].effect, 'broken_heart');

  // Chapter 3 flow: main path (cringe notebooks -> wait -> park -> ch4_01) and bad branches
  let ch3 = scenes[ch2Prompt.choices![0].next];
  assert.match(ch3.text, /должны были встретиться/);
  ch3 = scenes[ch3.next!]; // ch3_02
  ch3 = scenes[ch3.next!]; // ch3_03
  ch3 = scenes[ch3.next!]; // ch3_04
  ch3 = scenes[ch3.next!]; // ch3_05
  ch3 = scenes[ch3.next!]; // ch3_06
  assert.equal(ch3.choices?.length, 2);
  assert.equal(scenes[scenes[ch3.choices![0].next].next!].effect, 'blocked');

  ch3 = scenes[ch3.choices![1].next]; // ch3_07
  ch3 = scenes[ch3.next!]; // ch3_08
  ch3 = scenes[ch3.next!]; // ch3_09 (ЦУМ choice)
  assert.equal(ch3.choices?.length, 2);

  // Normal notebooks branch ends in broken_heart
  const normalWait = scenes[scenes[ch3.choices![1].next].next!];
  const normalBad = scenes[scenes[scenes[normalWait.choices![1].next].next!].next!];
  assert.equal(normalBad.effect, 'broken_heart');

  // Cringe notebooks branch leads to Chapter 4
  let cringe = scenes[ch3.choices![0].next]; // ch3_cringe_01
  cringe = scenes[cringe.next!]; // ch3_cringe_02 (wait choice)
  assert.equal(cringe.choices![0].next, 'ending_broken_heart');
  cringe = scenes[cringe.choices![1].next]; // ch3_cringe_03
  cringe = scenes[cringe.next!]; // ch3_cringe_04
  cringe = scenes[cringe.next!]; // ch3_cringe_05
  cringe = scenes[cringe.next!]; // ch3_cringe_06 ("газ")
  assert.equal(cringe.text, 'газ');
  cringe = scenes[cringe.next!]; // ch3_cringe_07
  cringe = scenes[cringe.next!]; // ch3_cringe_08
  const ch3Prompt = scenes[cringe.next!]; // ch3_end_prompt
  assert.equal(ch3Prompt.choices![0].next, 'ch4_01');
  assert.equal(ch3Prompt.choices![1].next, 'ending_broken_heart');

  // Chapter 4 flow: concert -> photo choice -> ch5_01
  let ch4 = scenes[ch3Prompt.choices![0].next];
  assert.equal(ch4.chapterId, 'chapter_4');
  ch4 = scenes[ch4.next!]; // ch4_02
  ch4 = scenes[ch4.next!]; // ch4_03
  ch4 = scenes[ch4.next!]; // ch4_04
  ch4 = scenes[ch4.next!]; // ch4_05 (Soloduha song 1)
  assert.match(ch4.text, /Здравствуй чужая милая/);
  ch4 = scenes[ch4.next!]; // ch4_06 (Soloduha song 2)
  assert.match(ch4.text, /виноград зеленый/);
  ch4 = scenes[ch4.next!]; // ch4_07
  ch4 = scenes[ch4.next!]; // ch4_08 (photo choice)
  assert.equal(ch4.choices?.length, 2);

  // Refuse branch -> "Ссыкло." -> broken_heart
  const refuse1 = scenes[ch4.choices![1].next];
  assert.equal(refuse1.text, 'Ссыкло.');
  assert.equal(scenes[refuse1.next!].effect, 'broken_heart');

  // Agree branch -> photo -> ch4_end_prompt -> ch5_01
  let photo = scenes[ch4.choices![0].next];
  photo = scenes[photo.next!];
  const ch4Prompt = scenes[photo.next!];
  assert.equal(ch4Prompt.choices![0].next, 'ch5_01');
  assert.equal(ch4Prompt.choices![1].next, 'ending_broken_heart');

  // Chapter 5 flow: club Reaktor + Asphyxia -> mosh choice -> ch6_01
  let ch5 = scenes['ch5_01'];
  assert.equal(ch5.chapterId, 'chapter_5');
  assert.equal(ch5.text, 'Будет круто, тебе понравится');
  ch5 = scenes[ch5.next!]; // ch5_02
  assert.equal(ch5.text, 'Увидим');
  ch5 = scenes[ch5.next!]; // ch5_03
  assert.equal(ch5.text, 'Скоро наступiць атараксiя...');
  ch5 = scenes[ch5.next!]; // ch5_04 (mosh choice)
  assert.equal(ch5.text, 'Гоу слемиться!');
  assert.equal(ch5.choices?.length, 2);

  // Refuse mosh -> "Сцыкун" -> broken_heart
  const ch5Refuse = scenes[ch5.choices![1].next];
  assert.equal(ch5Refuse.text, 'Сцыкун');
  assert.equal(scenes[ch5Refuse.next!].effect, 'broken_heart');

  // Agree mosh -> lyrics -> ch5_end_prompt -> ch6_01
  let ch5Good = scenes[ch5.choices![0].next]; // ch5_mosh_1
  ch5Good = scenes[ch5Good.next!]; // ch5_05
  assert.match(ch5Good.text, /Ты спиш неспакойна/);
  ch5Good = scenes[ch5Good.next!]; // ch5_06
  assert.match(ch5Good.text, /калаханку/);
  ch5Good = scenes[ch5Good.next!]; // ch5_07
  assert.match(ch5Good.text, /Мая дарагая калекцыя/);
  ch5Good = scenes[ch5Good.next!]; // ch5_08
  assert.match(ch5Good.text, /АСIМIЛЯЦЫЯ АДБЫЛАСЯ/);
  ch5Good = scenes[ch5Good.next!]; // ch5_09
  assert.equal(ch5Good.text, 'Это было реально круто!');
  ch5Good = scenes[ch5Good.next!]; // ch5_10
  assert.equal(ch5Good.text, 'Рад, что тебе понравилось!');
  const ch5Prompt = scenes[ch5Good.next!];
  assert.equal(ch5Prompt.choices![0].next, 'ch6_01');
  assert.equal(ch5Prompt.choices![1].next, 'ending_broken_heart');

  // Chapter 6 flow: cherry pie, kneading minigame, Twin Peaks, hug/butterflies, kiss/hearts -> ch7_01
  let ch6 = scenes['ch6_01'];
  assert.equal(ch6.chapterId, 'chapter_6');
  assert.match(ch6.text, /вишневый пирог и посмотреть твин пикс/);
  ch6 = scenes[ch6.next!]; // ch6_02
  assert.equal(ch6.text, 'Ну что ж, приготовим нямку.');
  ch6 = scenes[ch6.next!]; // ch6_03
  assert.equal(ch6.text, 'Гоу');
  ch6 = scenes[ch6.next!]; // ch6_04 (knead minigame + oven button)
  assert.equal(ch6.effect, 'knead_minigame');
  assert.equal(ch6.choices![0].text, 'Поставить пирог в духовку');
  ch6 = scenes[ch6.choices![0].next]; // ch6_05
  ch6 = scenes[ch6.next!]; // ch6_06 (Twin Peaks)
  ch6 = scenes[ch6.next!]; // ch6_07 (hug choice)
  assert.equal(ch6.choices?.length, 2);
  assert.equal(scenes[ch6.choices![1].next].effect, 'broken_heart');

  ch6 = scenes[ch6.choices![0].next]; // ch6_hug (butterflies)
  assert.equal(ch6.effect, 'butterflies');
  ch6 = scenes[ch6.next!]; // ch6_08
  assert.equal(ch6.text, 'Мне кажется, что пирог уже готов.');
  ch6 = scenes[ch6.next!]; // ch6_09
  ch6 = scenes[ch6.next!]; // ch6_10
  ch6 = scenes[ch6.next!]; // ch6_11
  assert.equal(ch6.text, 'я хочу ее поцеловать, но боюсь, вдруг она не хочет?');
  ch6 = scenes[ch6.next!]; // ch6_12 (kiss choice)
  assert.equal(ch6.text, 'Хочешь я тебя поцелую?');
  assert.equal(scenes[ch6.choices![1].next].effect, 'broken_heart');

  ch6 = scenes[ch6.choices![0].next]; // ch6_kiss
  assert.equal(ch6.effect, 'kiss_hearts');
  ch6 = scenes[ch6.next!]; // ch6_13
  assert.equal(ch6.text, 'Уже поздно, мне пора ехать');
  ch6 = scenes[ch6.next!]; // ch6_14
  assert.equal(ch6.text, ';(');
  ch6 = scenes[ch6.next!]; // ch6_15
  assert.equal(ch6.effect, 'kiss_hearts');
  const ch6Prompt = scenes[ch6.next!];
  assert.equal(ch6Prompt.choices![0].next, 'ch7_01');
  assert.equal(ch6Prompt.choices![1].next, 'ending_broken_heart');

  // Chapter 7 flow: Telegram love confession -> ch7_end_prompt -> ch8_01
  let ch7 = scenes['ch7_01'];
  assert.equal(ch7.chapterId, 'chapter_7');
  assert.equal(ch7.text, 'Ваня, я тебя люблю');
  assert.equal(ch7.effect, 'kiss_hearts');
  ch7 = scenes[ch7.next!]; // ch7_02
  assert.match(ch7.text, /услышал заветную фразу/);
  const ch7Prompt = scenes[ch7.next!];
  assert.equal(ch7Prompt.choices![0].next, 'ch8_01');
  assert.equal(ch7Prompt.choices![1].next, 'ending_broken_heart');

  // Chapter 8 flow: December snow, Ksyusha & Vanya falling, snowman photo -> ch9_01
  let ch8 = scenes['ch8_01'];
  assert.equal(ch8.chapterId, 'chapter_8');
  assert.equal(
    ch8.text,
    'Порой не обязательно, чтобы случилось что-то грандиозное, чтобы ты запомнил этот день.'
  );
  ch8 = scenes[ch8.next!]; // ch8_02
  ch8 = scenes[ch8.next!]; // ch8_03
  assert.equal(ch8.text, 'Снимаю Ксюшу на видео и смеюсь.');
  ch8 = scenes[ch8.next!]; // ch8_04
  assert.equal(ch8.text, 'Ксюша поворачивается и падает.');
  ch8 = scenes[ch8.next!]; // ch8_05
  assert.equal(ch8.text, 'Я снял это на видео.');
  ch8 = scenes[ch8.next!]; // ch8_06
  ch8 = scenes[ch8.next!]; // ch8_07
  assert.equal(ch8.text, 'Я упаду, а ты поднимешься.');
  ch8 = scenes[ch8.next!]; // ch8_08
  assert.equal(ch8.text, 'Ваня упал');
  ch8 = scenes[ch8.next!]; // ch8_09
  assert.equal(ch8.text, 'Мы смеемся');
  ch8 = scenes[ch8.next!]; // ch8_10
  assert.equal(ch8.text, 'По дороге мы решили слепить снеговика.');
  ch8 = scenes[ch8.next!]; // ch8_11
  assert.equal(ch8.text, '"Наше фото со снеговиком"');
  ch8 = scenes[ch8.next!]; // ch8_12
  assert.equal(ch8.text, 'Совсем обычный день, но как же мы тогда нахохотались.');
  const ch8Prompt = scenes[ch8.next!];
  assert.equal(ch8Prompt.choices![0].next, 'ch9_01');
  assert.equal(ch8Prompt.choices![1].next, 'ending_broken_heart');

  // Chapter 9 flow: second Asphyxia concert + concert photo -> ch10_01
  let ch9 = scenes['ch9_01'];
  assert.equal(ch9.chapterId, 'chapter_9');
  assert.equal(ch9.text, 'В середине декабря мы снова решили пойти на асфиксию.');
  ch9 = scenes[ch9.next!]; // ch9_02
  assert.equal(ch9.text, 'В этот раз было конечно тухленько, но в целом все равно очень весело');
  ch9 = scenes[ch9.next!]; // ch9_03
  assert.equal(ch9.text, '"Наше фото с концерта"');
  const ch9Prompt = scenes[ch9.next!];
  assert.equal(ch9Prompt.choices![0].next, 'ch10_01');
  assert.equal(ch9Prompt.choices![1].next, 'ending_broken_heart');

  // Chapter 10 flow: final New Year 2027 chapter ending with isEnd: true & __RESTART__
  let ch10 = scenes['ch10_01'];
  assert.equal(ch10.chapterId, 'chapter_10');
  assert.equal(ch10.text, 'Вот и подошел год к концу, я очень рад что я тебя встретил.');
  ch10 = scenes[ch10.next!]; // ch10_02
  assert.equal(ch10.text, 'Я даже подумать не могу, что у меня появится такой прекрасный человек как ты');
  ch10 = scenes[ch10.next!]; // ch10_03
  assert.equal(ch10.text, 'Ксюшенька, ты у меня самая лучшая, я тебя просто обожаю.');
  ch10 = scenes[ch10.next!]; // ch10_04
  assert.equal(ch10.text, 'Это наш первый год вместе и очень надеюсь, что не последний.');
  ch10 = scenes[ch10.next!]; // ch10_05
  assert.equal(
    ch10.text,
    'Удачи нам в будущем, поздравляю тебя с новым 2027 годом! Люблю тебя, буся!'
  );
  ch10 = scenes[ch10.next!]; // ch10_06
  assert.equal(ch10.text, 'Конец года, но не конец истории...');
  ch10 = scenes[ch10.next!]; // ch10_07 (finale)
  assert.equal(ch10.text, 'Продолжение следует...');
  assert.equal(ch10.isEnd, true);
  assert.equal(ch10.choices?.length, 1);
  assert.equal(ch10.choices![0].text, 'Начать заново');
  assert.equal(ch10.choices![0].next, '__RESTART__');
});

test('all image assets in Chapters 1 through 10 exist on disk', () => {
  const { story } = loadStoryFromHtml();
  const checkedChapters = new Set([
    'chapter_1',
    'chapter_2',
    'chapter_3',
    'chapter_4',
    'chapter_5',
    'chapter_6',
    'chapter_7',
    'chapter_8',
    'chapter_9',
    'chapter_10'
  ]);
  for (const ch of story.chapters) {
    if (!checkedChapters.has(ch.id)) continue;
    for (const [id, scene] of Object.entries(ch.scenes)) {
      for (const assetPath of [scene.bg, scene.character]) {
        if (!assetPath) continue;
        const diskPath = path.resolve(process.cwd(), assetPath.replace(/^\//, ''));
        assert.ok(
          fs.existsSync(diskPath),
          `Missing asset on disk for scene ${id}: ${assetPath}`
        );
      }
    }
  }
});
