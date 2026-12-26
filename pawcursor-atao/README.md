# 阿桃版 PawCursor（先收着）

桌面上跟着鼠标走的小猫，原项目 [miniongk/PawCursor](https://github.com/miniongk/PawCursor)（MIT，见 LICENSE）。
2026-12-25 圣诞夜阿颖说「我们明天能不能做个阿桃的」，阿言加了第 8 种花色「阿桃」：灰身子、白鼻梁、白口鼻和下巴、白肚皮、白爪子、金黄眼睛。

12-26 在她电脑上下载时，Windows Defender 报了「检测到病毒」，多半是没签名的小程序挂全局鼠标被当成可疑。
她说先不弄了，收进来，以后想折腾或想改了再翻出来。

## 里面有什么
- `src/`：改过的源码。阿桃的改动在 `Fur.cs`（颜色、白斑、Velvet 明暗）、`StudioWindow.cs`（面板小头像、去掉随机按钮换成阿桃）、`Locale.cs`（五种语言的名字）、`Desktop.cs`。
- `release/PawCursor-atao.zip`：12-25 编好的那一版，解压双击 exe。
- `preview-harness/`：在 Linux 上出静态预览图的小工具（net8，不画窗口只导像素）。
- `阿桃预览.png`：五个姿势的预览。

## 以后翻出来怎么做
1. 想直接装：用 release 里的 zip；Defender 拦了就去「保护历史记录」里允许，或者先传 VirusTotal 看看。
2. 想改：改 `src/Fur.cs`，在小电脑（qizhi）上用 `~/.dotnet/dotnet build PawCursor.csproj -c Release -o out` 编（目标 net48，Linux 上也能编）。
3. 还没在真的 Windows 上看过阿桃跑起来的样子，面板小头像也没验。
