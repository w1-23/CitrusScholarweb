import { useSite } from "../lib/site";

export function PrivacyPage() {
  const { config } = useSite();
  const days = config?.retention_days ?? 7;
  const name = config?.desktop_name || "Desktop";

  return (
    <div className="page-pad">
      <div className="page-inner prose">
        <h2 className="page-title">隐私政策</h2>
        <p className="page-lede">本页面说明本网站保存什么、不保存什么，以及你如何删除自己的数据。</p>

        <div className="card">
          <h3>我们保存什么</h3>
          <p>账号信息：邮箱、密码哈希（不可逆）、账号状态、注册时间。</p>
          <p>会话内容：你的问题与回答正文、引用元数据，用于让你在 {days} 天内回看。</p>
          <p>图片：仅在你主动上传时保存，随所属会话一起保留 {days} 天。</p>
          <p>用量记录：每人每天 10 次对话；调用时间与 token 统计仅用于额度核验和滥用防护，保留 30 天。</p>
        </div>

        <div className="card">
          <h3>我们不保存什么</h3>
          <p>不建立文件库、附件库或工作区，不提供任何文件管理入口。</p>
          <p>不保存与问答无关的浏览器指纹、通讯录、位置等信息。</p>
          <p>不把你的问答内容用于模型训练，也不出售给第三方。</p>
        </div>

        <div className="card">
          <h3>{days} 天自动删除</h3>
          <p>
            每个会话最后一次更新后满 {days} 天，系统会自动永久删除该会话的问题、回答、引用与图片，
            并从问答内核中清除对应上下文。账号资料不随会话删除。
          </p>
        </div>

        <div className="card">
          <h3>你可以随时删除</h3>
          <p>在左侧对话列表可以删除单个对话，或点击“清空”删除自己的全部会话内容。删除立即生效，无法恢复。</p>
        </div>

        <div className="card">
          <h3>第三方服务</h3>
          <p>
            问答会调用模型服务生成回答，并调用知识库与开放学术数据库（OpenAlex、Crossref、Europe PMC、PubMed）检索文献。
            发送给模型的内容仅限你的问题、必要的对话上下文与检索到的证据片段；不会发送你的账号密码。
          </p>
        </div>

        <div className="card">
          <h3>与 {name} 的关系</h3>
          <p>
            网页版与桌面版是两个独立产品，账号、会话、数据库互不相通。
            {name} 的数据保存在你自己的电脑上，本网站无法访问。
          </p>
        </div>

        <div className="card">
          <h3>安全</h3>
          <p>
            密码使用 scrypt 加盐哈希；登录使用带有效期的令牌；问答接口有频率与每日额度限制；
            内部检索与模型通道只允许本机调用。
          </p>
        </div>
      </div>
    </div>
  );
}
