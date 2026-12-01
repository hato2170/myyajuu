# Firestore セキュリティルール（schoolsns-9d994）

## いま何が問題か（2026-12-01 実測）

公開APIキー（`sns.html` に書かれているもの）だけで、**ログインしていなくても**次が読めていました。

| コレクション | 読めていた内容 |
|---|---|
| `posts` | 投稿本文・画像URL（845件） |
| `users` | 名前・自己紹介・フォロー一覧 |
| `messages` | **DMの本文・送信者・受信者** |

さらに、**`sheet_sessions`（ゲームの待合室・オンライン対戦の部屋）は今のルールで全拒否**されています。
実測（ログインした状態で計測）:

```
sheet_sessions を読む（status=waiting, limit 10） → permission-denied
sheet_sessions を読む（limit 40）            → permission-denied
sheet_sessions に部屋を作る（setDoc）         → permission-denied
```

＝ **ゲーム待合室の一覧が出ない（「一覧を取れませんでした」）・オンライン対戦の部屋が作れない**
状態です（今回の修正前から）。CPU対戦やソロのゲームは動きます。

`firestore.rules` は、この「未認証で全部読める」穴を閉じ、**同時にゲームの部屋を復活させる**案です。
**置いただけでは何も変わりません。**下の手順で適用してください。

## 適用のしかた（どちらか）

### A. Firebase コンソール（いちばん簡単）
1. https://console.firebase.google.com/project/schoolsns-9d994/firestore/rules を開く
2. `firestore.rules` の中身を全部コピーして貼り付ける
3. 「公開」を押す（反映は数十秒）

### B. Firebase CLI
```bash
npm i -g firebase-tools
firebase login
firebase use schoolsns-9d994
firebase deploy --only firestore:rules
```
（`firebase.json` に `{"firestore":{"rules":"firestore.rules"}}` が必要）

## 適用すると何が変わるか

- **変わる**: ログインしていない人は、投稿・ユーザー情報・DMを一切読めなくなる（＝URLを知っているだけの人は入れない）
- **変わる**: 自分で `role: "admin"` や `banned: false` に書き換えられなくなる（管理者だけが変更できる）
- **直る**: ゲーム待合室の一覧・オンライン対戦の部屋づくり（今はルールで全部拒否されているため）
- **変わらない使い方**: ログイン後のタイムライン・プロフィール・DM・ゲームの部屋は今までどおり動く想定

## 適用前に必ず確認すること

1. **管理者アカウントの `role` をコンソールで `admin` にしておく**
   （アプリの管理画面から role を変える操作は、このルールでは「すでに管理者の人」しかできません）
2. 適用後、iPhone で **ログイン → タイムライン → DM → ゲーム広場（待合室） → オンライン対戦の部屋づくり** を一通り開いて確認する
3. もし `permission-denied` が出たら、すぐコンソールのルールを「テストモード」に戻せば元に戻ります
   （ルールは戻せますが、**データは消えません**）

## 残っている課題（このルールでも完全には閉じられない）

- **DM（messages）は「ログインしていれば誰でも読める」まま**です。
  当事者だけに絞るには、`sns.html` のDMスレッド取得を
  `where("conversationId","==",cid)` の1本から、
  `+ where("senderId","==",uid)` と `+ where("receiverId","==",uid)` の2本に変えて、
  結果をマージする必要があります（`conversationId` だけのクエリは、ルール側で
  「自分が当事者だ」と証明できないため）。
  本筋は、送信・既読をサーバー（mokori / filterexit）のAPI経由に寄せることです。
- 投稿に不審な外部URL（`https://kaitttoooo.hospitaldelninodif.gob.mx/`、名前 `me`）を含む
  スパムが1件あります。ルール適用後は管理者アカウントで削除してください。
