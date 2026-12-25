// Firebase コンソール > プロジェクトの設定 > マイアプリ に表示される値を貼り付ける。
// この値はブラウザに配信される公開情報で、秘密鍵ではない(アクセス制御は firestore.rules が行う)。
// projectId が空の間は「お試しモード」になり、データはその端末だけに保存される。
export const firebaseConfig = {
  apiKey: 'AIzaSyCYZOkvwtf7AZLPG_V4UfNfiW9T5vptuAE',
  authDomain: 'payment-split-88110.firebaseapp.com',
  projectId: 'payment-split-88110',
  appId: '1:697906146424:web:4230c9a290dec5fc5dd18d',
}
