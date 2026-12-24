# 第三方组件与许可声明

## Hypora

Hypora 本身以 GNU General Public License v3.0（GPL-3.0）发布，完整许可证见仓库根目录的 [`LICENSE`](LICENSE)。

## PlantUML

Hypora 安装包内置 PlantUML 1.2026.10 的 GraalVM 原生 Windows x64 运行时（`plantuml.exe` 及同目录原生 DLL），用于在本地完全离线地渲染 Markdown 中的 `plantuml` 代码块；不需要用户另行安装 Java。

- 组件与版本：PlantUML 1.2026.10
- 许可证：GNU General Public License v3.0 或更高版本（GPL-3.0-or-later）
- 版权归属：PlantUML 项目及其作者与贡献者（Copyright © PlantUML project contributors）
- 随包原生文件来源：PlantUML 官方发布包 `native-plantuml-windows-amd64-1.2026.10.zip`
  - 下载地址：<https://github.com/plantuml/plantuml/releases/download/v1.2026.10/native-plantuml-windows-amd64-1.2026.10.zip>
  - SHA256：`15cbbed35cbc7a35a22090168b0b346ee3babd290dc23b6e51b291cc9554d709`
- 对应源码与发布页面：<https://github.com/plantuml/plantuml/releases/tag/v1.2026.10>
- 许可证全文：[`resources/licenses/PlantUML-GPL-3.0.txt`](resources/licenses/PlantUML-GPL-3.0.txt)

安装后，原生运行时位于应用资源目录的 `resources/plantuml/native/`，同目录的 `manifest.json` 列出了随包分发的每个文件及其大小与 SHA256；许可证文件位于 `resources/licenses/PlantUML-GPL-3.0.txt`，本声明文件位于 `resources/THIRD_PARTY_NOTICES.md`。Hypora 未修改 PlantUML 二进制，仅在独立子进程中以受限环境变量（`PLANTUML_SECURITY_PROFILE=SANDBOX`）和固定参数调用它完成渲染。
