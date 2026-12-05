<div align="center">

<img src="public/icons/run/icon.png" width="96" alt="Koring Launcher" />

# Koring Launcher

**装好就能玩的 Minecraft 启动器**

不同版本、不同加载器，各自成一个实例，互不干扰。<br/>
启动前先帮你把文件和依赖检查一遍，缺什么补什么，崩了也告诉你为什么。

**简体中文** · [Releases][releases-link] · [更新日志][releases-link] · [反馈问题][issues-link] · [开发文档](./DEV.md)

<!-- SHIELD GROUP -->

[![][release-shield]][releases-link]
[![][platform-shield]][releases-link]
[![][build-shield]][build-link]
[![][license-shield]][license-link]
[![][stars-shield]][stars-link]

</div>

<details>
<summary><kbd>目录</kbd></summary>

#### TOC

- [👋🏻 开始使用](#-开始使用)
- [✨ 功能](#-功能)
  - [`1` 实例管理](#1-实例管理)
  - [`2` 启动前检查](#2-启动前检查)
  - [`3` 崩溃分析](#3-崩溃分析)
  - [`4` 下载源](#4-下载源)
  - [`5` 账号](#5-账号)
  - [`6` 界面与个性化](#6-界面与个性化)
- [🖼️ 界面预览](#️-界面预览)
- [⬇️ 下载与安装](#️-下载与安装)
- [🚧 项目状态](#-项目状态)
- [⌨️ 本地开发](#️-本地开发)
- [🤝 参与贡献](#-参与贡献)
- [📄 许可证](#-许可证)

<br/>

</details>

## 👋🏻 开始使用

Koring Launcher 是一款跨平台的 Minecraft 桌面启动器，支持 Windows、macOS 和 Linux，基于 Electron + React 构建。

它想解决的其实就三件事：**装得上、启动得起来、出了问题看得懂**。所以它没有把设置摊满屏，也不会带着缺了一半的文件硬把游戏拉起来——该检查的在启动前检查，该修的一键修好。

> [!NOTE]
> 启动、实例管理、崩溃分析、资讯和自动更新已经可以日常使用。资源中心、联机和微软账号入口还在完善，进度见 [项目状态](#-项目状态)。

四步开始：

1. 从 [Releases][releases-link] 下载对应平台的安装包；
2. 第一次打开时跟着引导走完语言、协议和设备校验；
3. 在「实例」页新建一个实例，或者导入你已有的游戏目录；
4. 选中实例，回到首页点「启动游戏」。

## ✨ 功能

### `1` 实例管理

每个实例是一套独立的组合：一个 Minecraft 版本、一个加载器（Forge / NeoForge / Fabric / Quilt / OptiFine），再加上它自己的模组、存档和配置。

- 支持多个 `.minecraft` 目录，也能一键导入已有目录里的版本；
- 实例里直接管理模组、存档、截图、资源包和光影包，不用去文件夹里翻；
- 版本隔离有三档（实例目录 / 版本目录 / 不隔离），切换时不会搬动你已有的文件。

### `2` 启动前检查

点下启动之后、游戏打开之前，启动器会先核对版本文件、客户端 JAR 和依赖库是否完整。缺了就明确告诉你缺什么，并提供一键补全，而不是让你对着闪退猜。

Java 也是同理：按 Minecraft 版本自动匹配合适的 Java 大版本，找不到合适的会提示；你也可以手动指定路径、扫描本机 Java，并调整内存和 JVM 参数。

安装、补全、下载都会进入同一个任务队列，进度、日志、暂停和重试都在那里，不会开一堆看不见的后台进程。

### `3` 崩溃分析

游戏崩了，不用把整份日志丢给别人看。

日志页会分析崩溃报告和最新日志，给出一句结论、判断依据和修复建议。目前内置二十多条常见原因——内存不足、Java 版本不对、模组冲突、缺前置、Mixin 注入失败、显卡驱动问题等；没命中规则时，也会给一份兜底的排查顺序，而不是只甩回原始日志。

### `4` 下载源

内置三个下载源：BMCLAPI 镜像、Mojang 官方源和自定义镜像。并发线程数可调，切换后立即生效，不用重启启动器。设置页能预览当前实际生效的资源地址，下载慢的时候至少知道慢在哪。

### `5` 账号

- **离线账号**：按规范生成离线 UUID，适合离线和局域网游戏；
- **LittleSkin**：用皮肤站账号登录；
- **Koring 账号**：扫码登录，凭据加密保存，和游戏账号互不影响；
- **微软正版账号**：登录核心已接入，界面入口还在完善。

另有设备校验与版本激活：服务端可以下发运行公告、强制升级或停用某个版本，启动器会把原因说清楚并引导你去更新，不会无声退出。

### `6` 界面与个性化

无边框窗口、自绘标题栏、深浅色主题。背景可以换颜色、渐变或自己的壁纸，并调整模糊和透明度；不喜欢动画的话，设置里有减少动画、减少透明度和高对比度选项。

更新分两个通道，在「设置 → 关于」里切换：**慢走模式**只收正式版，**跑步模式**还能收到测试版。更新包下载后会先校验完整性再安装。

## 🖼️ 界面预览

> 截图正在整理。欢迎把截图放进 `docs/screenshots/` 并在 PR 里补到这里。

<!--
  <img src="docs/screenshots/home.png" width="720" alt="主界面" />
-->

## ⬇️ 下载与安装

到 [Releases][releases-link] 下载最新版：

| 平台 | 安装包 | 说明 |
| --- | --- | --- |
| Windows | NSIS 安装程序 | 可自选安装目录，带桌面和开始菜单快捷方式 |
| macOS | DMG / ZIP | Apple Silicon 与 Intel 两种构建 |
| Linux | AppImage | 加上可执行权限即可运行 |

系统要求：Windows 10 / 11（x64）、macOS（Apple Silicon 或 Intel）、主流 x64 Linux 桌面发行版。玩游戏需要可用的 Java，启动器会自动匹配和校验。

配置、账号和崩溃日志都存在用户数据目录（Windows 下是 `%APPDATA%\Koring Launcher`），不在安装目录里，所以升级或重装不会丢配置。

> Windows 安装包目前使用测试证书签名，部分系统可能仍会提示「未知发布者」；macOS 构建暂未签名，第一次打开被拦截时，在「系统设置 → 隐私与安全」里允许即可。

## 🚧 项目状态

**已可用**

- 首页启动、启动前核验与一键补全
- 多目录实例管理：新建、导入、体检、修复
- 实例内的模组、存档、截图、资源包和日志管理
- 崩溃分析、Minecraft 官方资讯、任务队列
- 离线 / LittleSkin 账号、设备校验与版本激活
- 双通道自动更新、首次启动与更新后引导

**还在做**

- [ ] 资源中心入口：浏览和安装界面主体已完成，暂未在正式版开放
- [ ] 联机：陶瓦联机已实装，以太联机还是占位
- [ ] 微软正版与 Koring 账号的界面入口
- [ ] 整合包安装与导出、模组依赖检查
- [ ] macOS 签名与公证、Windows 正式证书
- [ ] 界面文案的多语言外置（目前可选简体中文 / English）

## ⌨️ 本地开发

环境与仓库约定见 [DEV.md](./DEV.md) 和 [AGENTS.md](./AGENTS.md)，这里只列最常用的：

```bash
$ git clone https://github.com/dream-pep/koring-launcher.git
$ cd koring-launcher
$ pnpm install
$ pnpm dev          # 完整开发环境（renderer + main）
$ pnpm dist:win     # 打 Windows 安装包（mac / linux 用 dist:mac / dist:linux）
```

技术栈：Electron + React 19 + Vite + TypeScript，包管理用 pnpm。打包前会先通过 `pnpm fetch:terracotta` 预取陶瓦联机二进制，失败只警告、不阻断构建。

## 🤝 参与贡献

欢迎 Fork 后基于 `master` 提 Pull Request，提交信息建议用约定式前缀（`feat:` / `fix:` / `docs:` / `refactor:` …）。

遇到问题可以：

- 在启动器「设置 → 服务与反馈」里提交[在线反馈][feedback-link]；
- 或者直接在本仓库提 [Issue][issues-link]，附上实例的日志页分析结果会更好排查。

## 📄 许可证

本项目使用自定义 **LingkeLice 1.0（LL-1.0）** 许可证，版权归 Shenzhen Lingke Network Technology Co., Ltd.（深圳瓴克网络科技有限公司）所有。

简单说：**非商业用途**可以自由使用、复制、修改和分发；**商业用途**（包括集成进商业产品、商业化提供服务或直接 / 间接获利）需要事先取得书面授权。全文见 [LICENSE](./LICENSE)，商业授权请联系版权所有者。

---

<div align="center">

如果 Koring Launcher 帮你省了折腾启动器的时间，欢迎点个 Star ⭐️

</div>

<!-- LINK GROUP -->

[releases-link]: https://github.com/dream-pep/koring-launcher/releases
[issues-link]: https://github.com/dream-pep/koring-launcher/issues
[build-link]: https://github.com/dream-pep/koring-launcher/actions/workflows/release.yml
[license-link]: ./LICENSE
[stars-link]: https://github.com/dream-pep/koring-launcher/stargazers
[feedback-link]: https://lingke.youtrack.cloud/form/aa6a005d-2559-4e92-a0f5-d3898f377ef8

[release-shield]: https://img.shields.io/github/v/release/dream-pep/koring-launcher?display_name=release&label=Release&logo=github&color=4c6ef5
[platform-shield]: https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-8a94a6
[build-shield]: https://github.com/dream-pep/koring-launcher/actions/workflows/release.yml/badge.svg
[license-shield]: https://img.shields.io/badge/license-LL--1.0-7d5fb8
[stars-shield]: https://img.shields.io/github/stars/dream-pep/koring-launcher?style=social
