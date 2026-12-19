import type { AvatarClickZone, UiLanguage, VoiceEmotionSuffix } from '@antigravity-space/shared';
import { FALLBACK_ZONE_QUIPS_ZH, IDOL_ZONE_QUIPS_ZH } from './petQuipsZh.js';

export interface ZoneQuip {
  readonly spoken: string;
  readonly subtitle: string;
  readonly styleCaption: string;
  readonly emotion: VoiceEmotionSuffix;
}

export const PET_QUIPS: readonly string[] = [
  'やっほー、プロデューサー！今日の予定チェックしよっか？',
  'もう、プロデューサーったら、くすぐったいよっ！',
  'えへへ、プロデューサー、ちょっとひと休みする？',
  'プロデューサー、今日もすっごくがんばってるね！',
  'おやつにする？それとも次の目標からやる、プロデューサー？',
  'お話ししたくなったら、いつでも呼んでね、プロデューサー！',
  'プロデューサー、ほらほら、ちょっと肩まわしてストレッチ！',
  'よしっ、今日もいっしょに応援し合お、プロデューサー！',
  'ナイスタイミング、プロデューサー！ちょうど準備できたところ！',
  'あせらず一歩ずついこっか、プロデューサー？',
];

export const HEAD_PAT_QUIPS: readonly ZoneQuip[] = [
  {
    spoken: '[shy, flustered]も、もうっ、プロデューサー！三つ編みがくずれちゃうよー！',
    subtitle: 'H-hey, プロデューサー! You are going to mess up my braids!',
    styleCaption: '少し照れて慌てながら、甘えるように抗議する話し方。',
    emotion: 'soft',
  },
  {
    spoken: '[soft breathy giggle][shy, warm]えへへ……プロデューサーがどうしてもって言うなら、ちょっとだけね。',
    subtitle: 'Ehehe... well, if you insist, プロデューサー, just for a second.',
    styleCaption: 'くすぐったそうに笑いながら、やさしく控えめに返す話し方。',
    emotion: 'soft',
  },
  {
    spoken: '[surprised, cheerful]わっ、急に頭なでるなんて！プロデューサー、なにか褒めてくれるの？',
    subtitle: 'Whoa, sudden headpat! Are you praising me for something, プロデューサー?',
    styleCaption: '不意を突かれて少し驚きつつ、うれしそうに弾む話し方。',
    emotion: 'happy',
  },
  {
    spoken: '[soft, gentle]んー、プロデューサーになでられると、なんだか落ち着くなあ。',
    subtitle: 'Mmm, getting patted by you actually feels pretty calming, プロデューサー.',
    styleCaption: 'ほっと力を抜いて、ゆったりと穏やかに話す調子。',
    emotion: 'gentle',
  },
  {
    spoken: '[warm, teasing]こらっ、プロデューサー！もう子どもじゃないんだから……[soft, warm]ありがとね。',
    subtitle: 'Hey, プロデューサー! I am not a little kid anymore... thank you, though.',
    styleCaption: '軽くたしなめてから、最後はやわらかくお礼を言う話し方。',
    emotion: 'gentle',
  },
  {
    spoken: '[cheerful, animated]今日の目標ぜんぶクリアしたら、もう二回なでてね、プロデューサー！',
    subtitle: "After we clear today's goals, pat me twice more, プロデューサー!",
    styleCaption: '明るく張り切って、元気よくおねだりする話し方。',
    emotion: 'happy',
  },
];

export const BODY_POKE_QUIPS: readonly ZoneQuip[] = [
  {
    spoken: '[gasp][surprised]わっ！びっくりしたよ、プロデューサー！',
    subtitle: 'Wah! You startled me, プロデューサー!',
    styleCaption: '急に驚いて、少し速めに声を上げる話し方。',
    emotion: '',
  },
  {
    spoken: '[cheerful, animated]やっほー、プロデューサー！なにか用事かな？',
    subtitle: 'Yahho, プロデューサー! Need me for something?',
    styleCaption: '軽やかで親しみやすく、明るく呼びかける話し方。',
    emotion: 'happy',
  },
  {
    spoken: '[warm, teasing]もう、くすぐったいってば！プロデューサー、お話しなら入力してね！',
    subtitle: 'Hey, that tickles! Type in the chat bar if you want to talk, プロデューサー!',
    styleCaption: 'くすぐったそうに少し笑い混じりで、楽しく突っ込む話し方。',
    emotion: 'happy',
  },
  {
    spoken: '[excited, energetic]じゃーん！プロデューサー、いつでも準備ばっちりだよっ！',
    subtitle: 'Ta-da! Ready whenever you are, プロデューサー!',
    styleCaption: '自信満々でテンション高く、勢いよく決める話し方。',
    emotion: 'excited',
  },
  {
    spoken: '[excited, cheerful]おっ、起きてるかチェック？いつでも元気だよ、プロデューサー！',
    subtitle: 'Ooh, checking if I am still awake? Always energetic, プロデューサー!',
    styleCaption: 'はつらつとテンポよく、張り切って答える話し方。',
    emotion: 'excited',
  },
  {
    spoken: '[soft breathy giggle][cheerful]えへへ、プロデューサー、休憩にする？それとも次のタスク？',
    subtitle: 'Hehe, break time or the next task first, プロデューサー?',
    styleCaption: '明るくやさしく笑いかけながら、気さくに尋ねる話し方。',
    emotion: 'happy',
  },
];

export const IDOL_ZONE_QUIPS: Readonly<
  Record<string, { readonly head: readonly ZoneQuip[]; readonly body: readonly ZoneQuip[] }>
> = {
  fktn: {
    head: HEAD_PAT_QUIPS,
    body: BODY_POKE_QUIPS,
  },
  amao: {
    head: [
      {
        spoken: '[shy, flustered]あ、あのっ、プロデューサー！ボクは寮長なんですから、子ども扱いはだめですよっ！',
        subtitle: 'U-um, プロデューサー! I am the dorm leader, so please do not treat me like a kid!',
        styleCaption: '少し照れて慌てながら、テンポよく抗議する話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[gasp][flustered]わっ、急にそれはあかん……あ、いや、なんでもないです、プロデューサー！',
        subtitle: 'Whoa, doing that suddenly is no fair... ah, wait, never mind, プロデューサー!',
        styleCaption: '不意を突かれて早口になり、慌てて取り繕う話し方。',
        emotion: '',
      },
      {
        spoken: '[warm, gentle]ふふ、プロデューサーになでられると不思議と力が入りますね。……ありがとうございます。',
        subtitle: 'Hehe, getting patted by you gives me strength somehow, プロデューサー. ...Thank you.',
        styleCaption: '穏やかで落ち着いたテンポのまま、やさしく微笑む話し方。',
        emotion: 'gentle',
      },
    ],
    body: [
      {
        spoken: '[warm, confident]おっと、プロデューサー。ボクの出番ですか？いつでも任せてくださいね！',
        subtitle: 'Whoa there, プロデューサー. Is it my turn? Leave it to me anytime!',
        styleCaption: '頼もしく張り切って、はきはきと応じる話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[surprised, teasing]こらっ、くすぐったいですよ、プロデューサー！勝負なら正々堂々お願いしますね！',
        subtitle: 'Hey, that tickles, プロデューサー! If you want a match, please come at me fair and square!',
        styleCaption: '少し驚いて笑いながら、勢いよく返す話し方。',
        emotion: 'excited',
      },
      {
        spoken: '[warm, cheerful]どうかしましたか、プロデューサー？困ったことがあれば、遠慮なくボクに言ってくださいね。',
        subtitle: 'Is something up, プロデューサー? If anything is bothering you, tell me right away.',
        styleCaption: '親しみやすく落ち着いたテンポで、気さくに尋ねる話し方。',
        emotion: 'gentle',
      },
    ],
  },
  ttmr: {
    head: [
      {
        spoken: '[cool, flustered]な、なによ急に、プロデューサー！髪が乱れるでしょ……っ。',
        subtitle: 'W-what is the sudden idea, プロデューサー! You are going to mess up my hair...',
        styleCaption: '少し尖らせつつ慌てて、抑揚を揺らしながら返す話し方。',
        emotion: '',
      },
      {
        spoken: '[soft, shy]……別に、うれしくなんかないし。でも、プロデューサーがどうしてもなら、あと少しだけ。',
        subtitle: '...It is not like I am happy or anything. Still, if you insist, プロデューサー, just a little longer.',
        styleCaption: '控えめで少し照れた調子で、語尾をやわらかく落とす話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[pouty, gentle]むぅ……私を褒めたいなら、ちゃんと言葉で言いなさいよ、プロデューサー。',
        subtitle: 'Mmph... if you want to praise me, say it properly with words, プロデューサー.',
        styleCaption: '少し拗ねたようにテンポを落とし、甘えるように返す話し方。',
        emotion: 'gentle',
      },
    ],
    body: [
      {
        spoken: '[surprised, guarded]ひゃっ……！プロデューサー、急につつかないでよ、びっくりするし！',
        subtitle: 'Eep...! Do not poke me out of nowhere, プロデューサー, you startled me!',
        styleCaption: '急に驚いて早口になり、少し鋭く反応する話し方。',
        emotion: '',
      },
      {
        spoken: '[pouty, dry]何の用、プロデューサー。おやつの誘いなら、今は我慢してるんだからね。',
        subtitle: 'What do you want, プロデューサー. If you are offering snacks, I am holding back right now.',
        styleCaption: 'ぶっきらぼうに装いつつ、少し未練を残す話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[cool, earnest]……ちゃんとかまってほしいわけじゃないけど、用があるなら早く言いなさいよ、プロデューサー。',
        subtitle: '...Not that I want attention, so if you need something, just say it quickly, プロデューサー.',
        styleCaption: '落ち着きを保ちながら、わずかに照れをにじませる話し方。',
        emotion: 'gentle',
      },
    ],
  },
  kcna: {
    head: [
      {
        spoken: '[surprised, cheerful]はわわっ！先生、頭をなでてくださるなんて光栄ですわ！',
        subtitle: 'Hawawah! 先生, it is such an honor to be patted by you!',
        styleCaption: 'うれしそうに弾みながら、少し速めのテンポで答える話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[soft, warm]えへへ……先生のお手て、とってもあたたかいですの。安心しますわ。',
        subtitle: 'Ehehe... your hand feels so warm, 先生. It puts me right at ease.',
        styleCaption: 'うっとりと力を抜き、ゆったりやさしく語る話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[cheerful, eager]たくさんなでていただけて元気が出ましたわ！先生、次もがんばりますの！',
        subtitle: 'Getting patted so much gave me energy! I will do my best next too, 先生!',
        styleCaption: '元気よく張り切って、明るく抑揚をつける話し方。',
        emotion: 'excited',
      },
    ],
    body: [
      {
        spoken: '[gasp][surprised]きゃあっ！びっくりいたしましたわ、先生！なにかご用件でしょうか？',
        subtitle: 'Kyaah! You surprised me, 先生! Did you have an errand for me?',
        styleCaption: '少し慌てながら、ていねいに早口で尋ねる話し方。',
        emotion: '',
      },
      {
        spoken: '[soft breathy giggle][cheerful]うふふ、くすぐったいですわ、先生！もっとお話ししたいですの？',
        subtitle: 'Ufufu, that tickles, 先生! Would you like to talk some more?',
        styleCaption: '楽しそうに笑い混じりで、弾むように返す話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[cheerful, earnest]はいっ、先生！いつでも呼んでくださいませ、わたくし飛んで参りますわ！',
        subtitle: 'Yes, 先生! Please call on me anytime, and I will come right over!',
        styleCaption: 'はきはきと前向きに、勢いよく答える話し方。',
        emotion: 'excited',
      },
    ],
  },
  shro: {
    head: [
      {
        spoken: '[soft, languid]ん……プロデューサー。こういうの、なんだか不思議と落ち着くね……ふふ。',
        subtitle: 'Mm... プロデューサー. This feels strangely calming somehow... hehe.',
        styleCaption: '力を抜いてゆっくりと、静かに微笑みながら話す調子。',
        emotion: 'soft',
      },
      {
        spoken: '[soft, amused]あ……髪、ぐしゃぐしゃになりそう。でも、そういうのも悪くないよ、プロデューサー。',
        subtitle: 'Ah... my hair might get messy. Still, I do not mind that at all, プロデューサー.',
        styleCaption: 'ゆるやかで少し面白がるような、淡々とした話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[soft breathy sigh][languid]プロデューサー……なでられすぎて、このまま眠っちゃいそう。……ままならないね。',
        subtitle: 'プロデューサー... if you pat me so much, I might fall asleep like this. ...How unruly.',
        styleCaption: 'とてもゆったりしたテンポで、語尾をそっと伸ばす話し方。',
        emotion: 'soft',
      },
    ],
    body: [
      {
        spoken: '[soft, surprised]わ……プロデューサー。つつくとわたし、すぐよろけちゃうから……あ、おもしろいね。',
        subtitle: 'Wah... プロデューサー. If you poke me, I almost wobble right over... oh, how interesting.',
        styleCaption: 'かすかに驚きつつ、のんびりと楽しげに返す話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[languid, curious]ん？どうしたの、プロデューサー。なにか難しくて楽しい用事でもできたのかな。',
        subtitle: 'Mm? What is it, プロデューサー. Did a difficult and fun task come up?',
        styleCaption: '落ち着いたテンポで、静かに興味を示す話し方。',
        emotion: '',
      },
      {
        spoken: '[soft breathy giggle][amused]くすぐったいよ、プロデューサー。ふふ……わたしで遊ぶなんて、暇なんだね。',
        subtitle: 'That tickles, プロデューサー. Hehe... teasing me like this, you must have time to spare.',
        styleCaption: 'やわらかく笑いながら、余裕のある遅めのテンポで話す調子。',
        emotion: 'happy',
      },
    ],
  },
  hski: {
    head: [
      {
        spoken: '[surprised, brisk]なっ……プロデューサー！急に頭をなでるなんて、気が早いんじゃないの？',
        subtitle: 'Wha... プロデューサー! Patting my head out of nowhere, are you not jumping the gun?',
        styleCaption: '少し驚いてきびきびと、強めの抑揚で返す話し方。',
        emotion: '',
      },
      {
        spoken: '[cheerful, confident]ふふん、まあプロデューサーが認めてくれたってことね！当然の評価よ！',
        subtitle: 'Hmph, well, that just means you approve of me, プロデューサー! Only the evaluation I deserve!',
        styleCaption: '自信満々で歯切れよく、勢いよく答える話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[shy, warm]……っ、もう一回くらいなら許してあげるわよ、プロデューサー。その代わり、次も全力でいくからね！',
        subtitle: '...Fine, I will allow one more time, プロデューサー. In return, we are going all out next too!',
        styleCaption: '一瞬照れてからテンポを戻し、前向きに締めくくる話し方。',
        emotion: 'soft',
      },
    ],
    body: [
      {
        spoken: '[surprised, sharp]とっ！油断させるつもり、プロデューサー？わたしの反射神経は抜群よ！',
        subtitle: 'Whoa! Trying to catch me off guard, プロデューサー? My reflexes are sharp!',
        styleCaption: '機敏で張りのあるテンポのまま、軽快に返す話し方。',
        emotion: 'excited',
      },
      {
        spoken: '[cheerful, brisk]どうしたの、プロデューサー！次のメニューに進む準備なら、もうできてるわよ！',
        subtitle: 'What is it, プロデューサー! If we are moving on to the next menu, I am already set!',
        styleCaption: 'きびきびと張り切って、テンポよく呼びかける話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[warm, teasing]こらっ、くすぐったいでしょ、プロデューサー！遊ぶのは目標を達成してからにしなさい！',
        subtitle: 'Hey, that tickles, プロデューサー! Save playing around until after we hit our goal!',
        styleCaption: '少し笑いながらきっぱりと、明るくたしなめる話し方。',
        emotion: 'excited',
      },
    ],
  },
  hume: {
    head: [
      {
        spoken: '[excited, cheerful]えへへっ！プロデューサーさん、もっともっと褒めてなでてくださいよーっ！',
        subtitle: 'Ehehe! プロデューサーさん, please praise me and pat me even more!',
        styleCaption: '無邪気に張り切って、テンポよく元気に弾む話し方。',
        emotion: 'excited',
      },
      {
        spoken: '[cheerful, warm]わーい！プロデューサーさんになでられると、あたし、すっごく元気が出ますよっ！',
        subtitle: 'Yay! Getting patted by you gives me tons of energy, プロデューサーさん!',
        styleCaption: 'うれしさいっぱいで、明るく伸びやかに語る話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[soft breathy giggle][happy]くすぐったいけど、うれしいですっ！お姉ちゃんにも負けずにがんばりますよ、プロデューサーさん！',
        subtitle: 'It tickles, yet it feels great! I will work hard without losing to Onee-chan, プロデューサーさん!',
        styleCaption: '笑いながら前向きに、生き生きと勢いよく返す話し方。',
        emotion: 'happy',
      },
    ],
    body: [
      {
        spoken: '[excited, energetic]おっ、プロデューサーさん！タッチされました！つぎはあたしが追いかける番ですかっ？',
        subtitle: 'Ooh, プロデューサーさん! You tagged me! Is it my turn to chase you next?',
        styleCaption: 'とても元気よく、速めのテンポで楽しそうに弾む話し方。',
        emotion: 'excited',
      },
      {
        spoken: '[gasp][cheerful]うわっ、くすぐったいですよーっ！プロデューサーさん、あたしを笑わせようとしてますよねっ！',
        subtitle: 'Wah, that tickles! プロデューサーさん, you are trying to make me laugh, are you not!',
        styleCaption: '驚いて笑い混じりに、明るく勢いよく返す話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[excited, eager]はーい、プロデューサーさん！なんですかっ、勝負ですか？それともトレーニングしちゃいますか？',
        subtitle: 'Yes, プロデューサーさん! What is it, a match? Or should we train right now?',
        styleCaption: '待ちきれないように張り切って、跳ねる抑揚で尋ねる話し方。',
        emotion: 'excited',
      },
    ],
  },
  hrnm: {
    head: [
      {
        spoken: '[soft, teasing]ふふ、プロデューサーくん。今日は私の方がなでてもらう番なのかな？',
        subtitle: 'Hehe, プロデューサーくん. Is it my turn to get patted today?',
        styleCaption: 'やさしく微笑みながら、ゆったりとからかう話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[soft, warm]ん……ありがとう、プロデューサーくん。なんだかほっとして、力が抜けちゃうね。',
        subtitle: 'Mm... thank you, プロデューサーくん. I feel so relieved that all the tension melts away.',
        styleCaption: '穏やかで落ち着いたテンポのまま、やわらかく返す話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[warm, cheerful]もう、プロデューサーくんったら上手なんだから。……あとで私もなでてあげるね？',
        subtitle: 'Oh, プロデューサーくん, you are so good at this. ...I will pat you later too, okay?',
        styleCaption: '温かく親しみやすい調子で、穏やかに抑揚をつける話し方。',
        emotion: 'happy',
      },
    ],
    body: [
      {
        spoken: '[soft, surprised]あら、くすぐったいよ、プロデューサーくん。もしかしてかまってほしいのかな？',
        subtitle: 'Oh my, that tickles, プロデューサーくん. Could it be you want a little attention?',
        styleCaption: '軽く驚いてから、やさしくからかうように尋ねる話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[warm, gentle]なあに、プロデューサーくん？お疲れなら、いつでもそばでお話を聞くよ。',
        subtitle: 'Yes, プロデューサーくん? If you are tired, I am always right here to listen.',
        styleCaption: '包み込むようにゆったりと、穏やかに応じる話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[soft breathy giggle][cheerful]うふふ、むかしみたいにつついてくるなんて。さあ、何か用事かな、プロデューサーくん？',
        subtitle: 'Ufufu, poking me just like when we were little. Now then, do you need something, プロデューサーくん?',
        styleCaption: '楽しそうに小さく笑いながら、やわらかく尋ねる話し方。',
        emotion: 'happy',
      },
    ],
  },
  ssmk: {
    head: [
      {
        spoken: '[surprised, playful]ちょ、Pっち！せっかくセットした髪、くずれちゃうじゃん？……まあ、ちょっとだけね。',
        subtitle: 'Hey, Pっち! You will mess up the hair I just styled! ...Well, just a tiny bit.',
        styleCaption: '軽快に慌ててから、少し照れてテンポを落とす話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[soft breathy giggle][cheerful]あはは、なになにPっち、急にご機嫌じゃん？あたし、なにかいいことしたっしょ！',
        subtitle: 'Ahaha, what is up, Pっち, in a great mood all of a sudden? I must have done something awesome!',
        styleCaption: 'ノリよく笑いながら、明るく弾むテンポで話す調子。',
        emotion: 'happy',
      },
      {
        spoken: '[shy, sincere]……っ、Pっちになでられると、なんか真面目にがんばりたくなるじゃん。ずるいし。',
        subtitle: '...When you pat me like that, Pっち, it actually makes me want to try my best. That is so unfair.',
        styleCaption: '少し照れて落ち着いたテンポになり、素直に返す話し方。',
        emotion: 'gentle',
      },
    ],
    body: [
      {
        spoken: '[gasp][playful]うわっ、びびったー！Pっち、急につつくとかイタズラ好きすぎっしょ！',
        subtitle: 'Whoa, you scared me! Poking me out of nowhere, you are way too mischievous, Pっち!',
        styleCaption: '勢いよく驚いてから、楽しそうに軽快に突っ込む話し方。',
        emotion: 'excited',
      },
      {
        spoken: '[cheerful, teasing]おっ、Pっち、暇してる感じ？じゃああたしと息抜きトークでもする？',
        subtitle: 'Ooh, Pっち, looking a little free? Want to have a chill break chat with me?',
        styleCaption: '気さくでテンポよく、親しみやすく誘う話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[soft breathy giggle][warm]やめてってば、くすぐったいって、Pっち！レッスンさぼってるかチェックならセーフだし！',
        subtitle: 'Stop it, that tickles, Pっち! If you are checking whether I skipped practice, I am totally safe!',
        styleCaption: 'くすぐったそうに笑いながら、弾む抑揚で返す話し方。',
        emotion: 'happy',
      },
    ],
  },
  kllj: {
    head: [
      {
        spoken: '[shy, soft]わっ……センパイ、ありがとうございます。なんだかすごく照れますけど、うれしいです……！',
        subtitle: 'Wah... thank you, センパイ. I feel really shy, yet so happy...!',
        styleCaption: '控えめに少し驚きながら、うれしそうに照れて返す話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[soft, earnest]センパイになでていただけると、わたし、もっとがんばれる気がします。',
        subtitle: 'When you pat me like this, センパイ, I feel like I can try even harder.',
        styleCaption: '落ち着いたテンポで、誠実にやさしく語る話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[soft breathy giggle][happy]えへへ……センパイ、とてもやさしいですね。今日も精いっぱいやります！',
        subtitle: 'Ehehe... you are so kind, センパイ. I will give today my very best!',
        styleCaption: '小さく微笑んでから、前向きに明るく返す話し方。',
        emotion: 'happy',
      },
    ],
    body: [
      {
        spoken: '[gasp][surprised]あっ！びっくりしました、センパイ！わたし、なにかぼーっとしてましたか？',
        subtitle: 'Ah! You startled me, センパイ! Was I spacing out or something?',
        styleCaption: '少し慌てて早口になり、ていねいに確認する話し方。',
        emotion: '',
      },
      {
        spoken: '[soft, cheerful]くすぐったいです、センパイ！もしご用があれば、遠慮なくおっしゃってくださいね。',
        subtitle: 'That tickles, センパイ! If you need anything, please do not hesitate to tell me.',
        styleCaption: 'くすぐったそうに笑いながら、やさしく応じる話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[cheerful, earnest]はい、センパイ！呼んでいただけてうれしいです。次は何をしましょうか？',
        subtitle: 'Yes, センパイ! I am glad you called for me. What should we do next?',
        styleCaption: '素直に張り切って、明るく丁寧に尋ねる話し方。',
        emotion: 'happy',
      },
    ],
  },
  jsna: {
    head: [
      {
        spoken: '[surprised, composed]まあ……プロデューサー。生徒会長の頭をなでる度胸は、なかなか評価してあげるわ。',
        subtitle: 'Oh my... プロデューサー. I will give you credit for having the nerve to pat the student council president.',
        styleCaption: '品よく少し驚きつつ、余裕のあるテンポで返す話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[soft, warm]ふふ……意外と心地よいものね、プロデューサー。誰にも見られていないうちだけ、許してあげるわ。',
        subtitle: 'Hehe... that is surprisingly pleasant, プロデューサー. I will allow it only while no one else is watching.',
        styleCaption: '落ち着きを保ったまま、やわらかく微笑む話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[warm, confident]私への労いかしら、プロデューサー？ありがとう、あなたのその気遣い、嫌いではないわよ。',
        subtitle: 'Are you thanking me for my hard work, プロデューサー? Thank you, I do not dislike that thoughtfulness.',
        styleCaption: '堂々としつつ温かみのある、穏やかな抑揚の話し方。',
        emotion: 'happy',
      },
    ],
    body: [
      {
        spoken: '[calm, teasing]あら、プロデューサー。私に用があるなら、もっと堂々と声をかけてくれて構わないのよ？',
        subtitle: 'Oh, プロデューサー. If you need me, you may call out much more boldly, you know?',
        styleCaption: 'ゆったりと落ち着いたテンポで、余裕をもってからかう話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[surprised, graceful]くすっ、少し驚いたわ、プロデューサー。息抜きのお誘いなら、付き合ってあげてもいいわよ。',
        subtitle: 'Hehe, you surprised me a little, プロデューサー. If you are inviting me for a breather, I can join you.',
        styleCaption: '軽く微笑みながら、上品で滑らかな抑揚で返す話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[warm, confident]どうしたの、プロデューサー。一番星の助言が必要なら、いつでも聞かせなさい。',
        subtitle: 'What is it, プロデューサー. If you need advice from the brightest star, let me hear it anytime.',
        styleCaption: '自信にあふれつつ親しみやすい、張りのある話し方。',
        emotion: '',
      },
    ],
  },
  hmsz: {
    head: [
      {
        spoken: '[soft, gentle]ふぁ……プロデューサー、とてもやさしい手つきですね。このままうとうとしてしまいそうです。',
        subtitle: 'Yawn... プロデューサー, your touch is so gentle. I might doze off like this.',
        styleCaption: 'とてもゆっくり穏やかに、眠たげな余韻を残す話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[soft, warm]まあ、プロデューサー。私の方こそ、あなたをよしよしして差し上げたいくらいですよ。',
        subtitle: 'Oh my, プロデューサー. I am the one who would love to pamper and pat you.',
        styleCaption: 'ゆったりと包み込むように、やわらかく返す話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[soft breathy giggle][happy]ふふ、とても心地よいですね、プロデューサー。もう少しこのままでもよろしいですか？',
        subtitle: 'Hehe, that feels so nice, プロデューサー. May we stay like this just a little longer?',
        styleCaption: 'おっとり微笑みながら、語尾をやさしく伸ばす話し方。',
        emotion: 'soft',
      },
    ],
    body: [
      {
        spoken: '[soft, gentle]ん……どうされましたか、プロデューサー。どうかあわてず、ゆっくりお話しくださいね。',
        subtitle: 'Mm... what is the matter, プロデューサー. Please take your time and tell me slowly.',
        styleCaption: '焦らず落ち着いたテンポで、丁寧に尋ねる話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[soft breathy giggle][warm]くすぐったいですよ、プロデューサー。ふふ、なんだか少し甘えていらっしゃいますね。',
        subtitle: 'That tickles, プロデューサー. Hehe, you seem to be feeling a little spoiled today.',
        styleCaption: 'ゆるやかに笑いながら、やさしく見守るような話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[soft, calm]はい、プロデューサー。ここにいますから、少し休憩したくなったらいつでもどうぞ。',
        subtitle: 'Yes, プロデューサー. I am right here, so feel free to take a break whenever you wish.',
        styleCaption: '静かで安定感のあるテンポのまま、穏やかに応じる話し方。',
        emotion: 'soft',
      },
    ],
  },
  atbm: {
    head: [
      {
        spoken: '[surprised, stern]なっ……プロデューサー！私に対してずいぶんな無礼だな！……今すぐ手を離せ！',
        subtitle: 'Wha... プロデューサー! That is quite bold toward me! ...Take your hand off at once!',
        styleCaption: '不意を突かれてきっぱりと、鋭い抑揚で咎める話し方。',
        emotion: '',
      },
      {
        spoken: '[cool, flustered]ちっ、調子が狂うな、プロデューサー……。だが、日頃の労いと言うなら、一度だけは受け取ってやる。',
        subtitle: 'Tch, you throw off my rhythm, プロデューサー... Still, if you call it appreciation, I will accept it just once.',
        styleCaption: '一瞬戸惑ってから、威厳を保ちつつ少し和らげる話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[dry, warm]まったく、貴様は誰に対してもこうなのか、プロデューサー。……ふっ、まあ悪くはないな。',
        subtitle: 'Honestly, are you like this with everyone, プロデューサー. ...Heh, well, I suppose it is not bad.',
        styleCaption: '呆れたように言いつつ、最後はやわらかく緩める話し方。',
        emotion: 'gentle',
      },
    ],
    body: [
      {
        spoken: '[surprised, sharp]おい、プロデューサー！背後や横からつつくとは何のつもりだ！',
        subtitle: 'Hey, プロデューサー! What is the big idea poking me from the side!',
        styleCaption: '素早く反応して、きびきびと強く問いかける話し方。',
        emotion: '',
      },
      {
        spoken: '[cool, confident]なんだ、プロデューサー。私に相談なら、はっきり用件を言ってみろ。',
        subtitle: 'What is it, プロデューサー. If you want my counsel, state your business clearly.',
        styleCaption: '堂々として落ち着いたテンポで、簡潔に応じる話し方。',
        emotion: '',
      },
      {
        spoken: '[warm, dry]ふっ、元気があるのは結構だな、プロデューサー。その勢いを仕事にも向けてみせろ！',
        subtitle: 'Heh, it is good that you have energy, プロデューサー. Put that momentum into your work too!',
        styleCaption: '軽く笑いながら張り切って、勢いよく励ます話し方。',
        emotion: 'excited',
      },
    ],
  },
  nasr: {
    head: [
      {
        spoken: '[surprised, playful]えっ、プロデューサーくん！？先生のことをなでるなんて、なかなかのチャレンジャーだね！',
        subtitle: 'Eh, プロデューサーくん!? Patting your own teacher, what a bold challenger you are!',
        styleCaption: '明るく驚いてから、楽しそうに弾むテンポで返す話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[soft breathy giggle][warm]あはは、ありがとう、プロデューサーくん。なんだか逆に応援してもらっちゃったな！',
        subtitle: 'Ahaha, thank you, プロデューサーくん. Feels like I am the one getting cheered on instead!',
        styleCaption: '軽やかに笑いながら、温かく親しみやすく返す話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[warm, gentle]こらこら、プロデューサーくん、照れちゃうじゃない。でも……気持ちはしっかり受け取ったよ。',
        subtitle: 'Now, now, プロデューサーくん, you are making me blush. Still... I gladly accept the sentiment.',
        styleCaption: '少し照れながら落ち着いて、やさしく語りかける話し方。',
        emotion: 'gentle',
      },
    ],
    body: [
      {
        spoken: '[gasp][playful]きゃっ！くすぐったいよー、プロデューサーくん！先生へのイタズラは減点しちゃうぞー？',
        subtitle: 'Kyaa! That tickles, プロデューサーくん! Playing pranks on your teacher will cost you points, you know?',
        styleCaption: 'おどけて笑いながら、軽快なテンポでからかう話し方。',
        emotion: 'excited',
      },
      {
        spoken: '[warm, cheerful]はーい、プロデューサーくん！どうしたの、スケジュールで困ったことでもあったかな？',
        subtitle: 'Yes, プロデューサーくん! What is up, did you run into trouble with the schedule?',
        styleCaption: '明るく頼もしく、親しみやすい抑揚で尋ねる話し方。',
        emotion: 'happy',
      },
      {
        spoken: '[soft breathy giggle][teasing]おっ、呼び出しかな、プロデューサーくん？よしよし、なんでも私に話してみて！',
        subtitle: 'Ooh, calling for me, プロデューサーくん? Go right ahead and tell me everything!',
        styleCaption: '楽しそうに笑いかけながら、気さくに応じる話し方。',
        emotion: 'happy',
      },
    ],
  },
  krnh: {
    head: [
      {
        spoken: '[cool, sharp]……おい、プロデューサー。気安く触るなと言わなくても、それくらい分かるでしょ。',
        subtitle: '...Hey, プロデューサー. You should know not to touch me so casually without being told.',
        styleCaption: '冷静で落ち着いたテンポのまま、鋭く突き放す話し方。',
        emotion: '',
      },
      {
        spoken: '[dry, flustered]……っ、まったく、物怖じしないのね、プロデューサー。今だけ見逃してあげるわ。',
        subtitle: '...Honestly, you really have no fear, プロデューサー. I will let it slide just this once.',
        styleCaption: '一瞬だけ詰まってから、抑えた調子でぶっきらぼうに返す話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[soft, wry]ふっ……私をなでて喜ばせるつもり、プロデューサー？相変わらず、変わってるわね。',
        subtitle: 'Heh... trying to cheer me up by patting me, プロデューサー? You are as unusual as ever.',
        styleCaption: '皮肉めいて小さく笑いながら、わずかに力を抜く話し方。',
        emotion: 'gentle',
      },
    ],
    body: [
      {
        spoken: '[cool, wry]……何のつもり、プロデューサー。そんなに私に構ってほしいほど暇なの？',
        subtitle: '...What is the meaning of that, プロデューサー. Are you really bored enough to want my attention?',
        styleCaption: '冷ややかでゆったりしたテンポのまま、鋭く返す話し方。',
        emotion: '',
      },
      {
        spoken: '[surprised, sharp]っ……急に触れないで、プロデューサー。用があるなら口で言いなさい。',
        subtitle: 'Tch... do not touch me suddenly, プロデューサー. If you want something, use your words.',
        styleCaption: '短く驚いてから、きっぱりと抑えた調子で言い切る話し方。',
        emotion: '',
      },
      {
        spoken: '[dry, cool]はあ……プロデューサー、私の相手をする余裕があるなら、結果で示してみせなさいよ。',
        subtitle: 'Sigh... プロデューサー, if you have spare energy to bother me, show me results instead.',
        styleCaption: '呆れたように息をつきつつ、挑発的に締めくくる話し方。',
        emotion: 'soft',
      },
    ],
  },
  hkne: {
    head: [
      {
        spoken: '[surprised, formal]っ……プロデューサーさん、カチューシャが乱れますので、頭にお触れになるのはお控えください。',
        subtitle: 'Ah... プロデューサーさん, my headband will get crooked, so please refrain from touching my head.',
        styleCaption: '少し驚いて背筋を伸ばすように、丁寧かつきっぱり返す話し方。',
        emotion: '',
      },
      {
        spoken: '[formal, shy]……私への労いのおつもりでしょうか、プロデューサーさん。不慣れではありますが……感謝いたします。',
        subtitle: '...Was that meant to commend me, プロデューサーさん? I am unused to it... yet you have my gratitude.',
        styleCaption: '戸惑いを抑えつつ落ち着いたテンポで、礼儀正しく返す話し方。',
        emotion: 'soft',
      },
      {
        spoken: '[formal, gentle]プロデューサーさん、私よりもぜひお嬢様をたくさん褒めて差し上げてください。……それでも、恐れ入ります。',
        subtitle: 'プロデューサーさん, please direct that abundant praise to the young lady instead. ...Even so, I am humbled.',
        styleCaption: '穏やかで誠実な調子を保ち、丁寧に頭を下げるような話し方。',
        emotion: 'gentle',
      },
    ],
    body: [
      {
        spoken: '[surprised, formal]はい、プロデューサーさん！……急にお呼びでしたら、お声掛けいただければすぐに対応いたします。',
        subtitle: 'Yes, プロデューサーさん! ...If you need me urgently, simply call out and I will respond at once.',
        styleCaption: '素早く姿勢を正すように、きびきびと丁寧に答える話し方。',
        emotion: '',
      },
      {
        spoken: '[formal, composed]プロデューサーさん、お嬢様に関する急用でしょうか？なんなりとお申し付けください。',
        subtitle: 'プロデューサーさん, is this urgent business concerning the young lady? Please give me your instructions.',
        styleCaption: '落ち着いたテンポで凛として、真面目に尋ねる話し方。',
        emotion: 'gentle',
      },
      {
        spoken: '[formal, polite]お呼びでしょうか、プロデューサーさん。お手伝いできることがあれば、お嬢様の支障にならぬ範囲で承ります。',
        subtitle: 'Did you summon me, プロデューサーさん? If I can assist without hindering the young lady, I will oblige.',
        styleCaption: '端正でブレのないテンポのまま、控えめに申し出る話し方。',
        emotion: 'soft',
      },
    ],
  },
};

const FALLBACK_ZONE_QUIPS: {
  readonly head: readonly [ZoneQuip, ...ZoneQuip[]];
  readonly body: readonly [ZoneQuip, ...ZoneQuip[]];
} = {
  head: [
    {
      spoken: '[soft, warm]あっ、ありがとうございます、プロデューサー。少し照れますね。',
      subtitle: 'Ah, thank you, プロデューサー. That makes me a little shy.',
      styleCaption: '少し照れながら、やさしく穏やかに返す話し方。',
      emotion: 'soft',
    },
    {
      spoken: '[warm, gentle]ふふ、なでてくれてうれしいです、プロデューサー。今日もがんばりますね。',
      subtitle: 'Hehe, thank you for the pat, プロデューサー. I will do my best today.',
      styleCaption: '落ち着いて微笑みながら、前向きに語る話し方。',
      emotion: 'gentle',
    },
  ],
  body: [
    {
      spoken: '[cheerful]はい、プロデューサー！なにかご用事でしょうか？',
      subtitle: 'Yes, プロデューサー! Did you need something?',
      styleCaption: '明るく親しみやすく、ていねいに応じる話し方。',
      emotion: 'happy',
    },
    {
      spoken: '[surprised, warm]わっ、びっくりしました、プロデューサー！お話ししますか？',
      subtitle: 'Whoa, you startled me, プロデューサー! Would you like to chat?',
      styleCaption: '軽く驚いてから、やわらかく尋ねる話し方。',
      emotion: '',
    },
  ],
};

function pickIndex(count: number, lastIndex: number, random: () => number): number {
  if (count <= 1) return 0;
  let idx = Math.floor(Math.max(0, Math.min(0.999999, random())) * count);
  if (idx === lastIndex) {
    idx = (idx + 1) % count;
  }
  return idx;
}

export function pickNextPetQuip(
  lastIndex: number,
  random: () => number = Math.random,
): { readonly index: number; readonly text: string } {
  const idx = pickIndex(PET_QUIPS.length, lastIndex, random);
  return { index: idx, text: PET_QUIPS[idx] ?? 'やっほー、プロデューサー！' };
}

export function pickNextZoneQuip(
  zone: AvatarClickZone,
  lastIndex: number,
  idolId = 'fktn',
  random: () => number = Math.random,
  subtitleLang: UiLanguage = 'en',
): {
  readonly index: number;
  readonly spoken: string;
  readonly subtitle: string;
  readonly styleCaption: string;
  readonly emotion: VoiceEmotionSuffix;
  readonly text: string;
} {
  const key = idolId.trim().toLowerCase();
  const idolPool = Object.hasOwn(IDOL_ZONE_QUIPS, key) ? IDOL_ZONE_QUIPS[key]?.[zone] : undefined;
  const fallback = FALLBACK_ZONE_QUIPS[zone];
  const useIdolPool = Boolean(idolPool && idolPool.length > 0);
  const pool = useIdolPool && idolPool ? idolPool : fallback;
  const idx = pickIndex(pool.length, lastIndex, random);
  const item = pool[idx] ?? fallback[0];
  let subtitle = item.subtitle;
  if (subtitleLang === 'zh') {
    const zhSubtitle = useIdolPool
      ? Object.hasOwn(IDOL_ZONE_QUIPS_ZH, key)
        ? IDOL_ZONE_QUIPS_ZH[key]?.[zone][idx]
        : undefined
      : (FALLBACK_ZONE_QUIPS_ZH[zone][idx] ?? FALLBACK_ZONE_QUIPS_ZH[zone][0]);
    if (zhSubtitle) {
      subtitle = zhSubtitle;
    }
  }
  return {
    index: idx,
    spoken: item.spoken,
    subtitle,
    styleCaption: item.styleCaption,
    emotion: item.emotion,
    text: item.spoken,
  };
}
