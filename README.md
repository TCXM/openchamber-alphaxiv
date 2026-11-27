# alphaXiv for OpenChamber

[简体中文](#简体中文)

Discover and read research papers beside your OpenChamber chat. This is an independent community extension and is not affiliated with alphaXiv or OpenChamber.

![Explore showing trending alphaXiv papers, author information, and an explainer preview](docs/images/explore.png)

*Explore public feeds or search for a paper without signing in.*

<table>
  <tr>
    <td width="67%"><img src="docs/images/paper-details.png" alt="Paper details with the abstract, language selector, BibTeX, and related papers"></td>
    <td width="33%"><img src="docs/images/mobile-pdf-citation.png" alt="Mobile PDF reader with a selected passage and the Cite button"></td>
  </tr>
  <tr>
    <td><strong>Paper details</strong> · Read the abstract and available translations, see related work, and switch to the original PDF.</td>
    <td><strong>Mobile PDF</strong> · Select a passage and tap Cite to add it to your chat draft.</td>
  </tr>
</table>

## Install

Requires **OpenChamber 2.8.1 or newer**. Open **Settings → Extensions**, paste the following URL, choose **Add**, and review the permissions:

```text
https://github.com/TCXM/openchamber-alphaxiv.git
```

You can also download the install ZIP from [GitHub Releases](https://github.com/TCXM/openchamber-alphaxiv/releases/latest) and upload it in Settings → Extensions. Both packages are prebuilt. Git installs can check for updates from OpenChamber; replace ZIP installs manually.

On desktop, open **alphaXiv** from the right rail or sidebar's **Pages**. On mobile, open it from the workspace panel or **Sessions → More**. It runs on the OpenChamber server your device is connected to. VS Code does not load OpenChamber extensions.

## What you can do

- **Explore** without an account: browse trending and recent papers, filter by topic, and search by title, topic, or arXiv ID. Connect alphaXiv to see **For You** and browse your cloud library.
- **Read** the author abstract and alphaXiv's AI overview, switch to available translations, and see related papers and citation details. Play an explainer or audio summary when available.
- **Read the original PDF** from the Abstract tab. Other supported papers, including private uploads, open directly in PDF. Select a passage in the abstract or PDF to quote it in the chat draft, or use **Ask AI** to attach the paper. The extension does not send the message. An alphaXiv MCP connection is optional for an assistant that needs to retrieve the full source.
- **Use the floating PDF controls.** Open the top-left **PDF** menu to switch to the abstract, ask AI, or view annotations. Use the bottom-right page counter to jump to a page, zoom, or choose the original, sepia, or light gray paper color. The paper color is remembered across documents.
- **Save** a public paper to your alphaXiv library with the account connected. AlphaXiv notes and highlights are read-only here; add or edit them on alphaXiv, then refresh.

## Account and permissions

For personalized feeds and cloud content, create your own API key in **alphaXiv → Settings → MCP/API** and enter it in the extension's **Account** settings. The host service validates it and keeps it in the extension's data directory on your OpenChamber server. **Disconnect** removes that copy; revoke the key on alphaXiv if needed.

The install asks to run a local service and to load content from declared arXiv and alphaXiv asset origins. The service reads alphaXiv and arXiv, keeps a bounded in-memory paper cache, and writes library changes only when you explicitly save a paper. It does not write to your project files.

Some features use alphaXiv's website endpoints in addition to its [official MCP](https://www.alphaxiv.org/docs/mcp). These may change. An unavailable translation falls back to the original; the source link opens the paper on alphaXiv. API keys do not grant access to the custom feed subscription list or annotation write-back.

## Develop

Build with Node.js 22 or later:

```sh
npm ci
npm test
npm run build
```

Install the checkout by absolute folder path for development. The build generates `panel/main.js`, `service/main.js`, and `THIRD_PARTY_LICENSES.txt`. Commit the rebuilt files and bump `version` in `package.json` when releasing an update.

The extension code is [MIT licensed](LICENSE). [Bundled dependency licenses](THIRD_PARTY_LICENSES.txt) are included. The alphaXiv mark identifies the connected service and is not covered by the code license; alphaXiv media and paper contents are fetched at runtime.

## 简体中文

这是一个在 OpenChamber 里发现、阅读和引用论文的独立社区扩展。

1. 使用 OpenChamber **2.8.1 或更新版本**，在 **设置 → 扩展** 粘贴 `https://github.com/TCXM/openchamber-alphaxiv.git`，点「添加」并确认权限。也可下载 [Release 的安装 ZIP](https://github.com/TCXM/openchamber-alphaxiv/releases/latest) 上传。两种方式都不用自行构建。
2. 桌面从右侧栏或「页面」打开 **alphaXiv**；手机从工作区面板或「会话 → 更多」打开。
3. 「探索」的公开论文和搜索无需登录。要看个人推荐、书库或私有文献，在 alphaXiv 的 **Settings → MCP/API** 创建自己的 API key，填到扩展「账号」设置里。密钥保存在自己的 OpenChamber 服务器；断开连接会删除副本。

可以读作者摘要、alphaXiv AI 概述及可用译文，切换到原版 PDF，划选后把原文引用加进聊天草稿，不会自动发送。连接账号后可主动收藏论文；云端批注在扩展里只读。

点左上角的 **PDF** 菜单可切换到摘要、问 AI 或查看批注。点右下角的页码可跳页、缩放，或选择原色、米色和浅灰纸张。纸张颜色会记住。
