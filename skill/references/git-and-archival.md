# Git 源码管理与项目归档

## Git 源码管理（v1.11.33 起）

★用户要求后续插件项目都用 Git 管理源码。服务器已配置 GitHub SSH 认证（用户 `opyamorpen`）。

### 环境配置（已完成，无需重复）

- `git config --global user.name "opyamorpen"`
- `git config --global user.email "opyamorpen@users.noreply.github.com"`
- `git config --global init.defaultBranch main`
- SSH key: `~/.ssh/id_ed25519`（公钥已添加到 GitHub）
- 验证: `ssh -T git@github.com` → `Hi opyamorpen!`

### 新项目初始化

```bash
cd /root/<plugin-project>
git init
# 确认 .gitignore 已排除 node_modules/dist/.opk（ONES 脚手架自带）
git add -A && git commit -m "init"
# 在 GitHub 上创建仓库后：
git remote add origin git@github.com:opyamorpen/<repo-name>.git
git push -u origin main
```

### 日常开发

每次修改后 `git add -A && git commit -m "描述" && git push origin main`。**commit 后必须立即 push，不要积压。**

## 项目归档（暂停项目时释放服务器空间）

当项目暂时停止迭代、需要释放服务器空间时：

### 1. 打包源码 + 文档

```bash
cd /root && tar czf <project>-full.tar.gz \
  --exclude='<project>/node_modules' \
  --exclude='<project>/.git' \
  --exclude='<project>/backend/dist' \
  --exclude='<project>/web/dist' \
  --exclude='<project>/*.opk' \
  <project>/
```

★**包含 `package-lock.json`**（`npm install` 需要），不要排除。

### 2. 上传百度网盘

```bash
bypy upload "<project>-full.tar.gz" "/hermes/<项目目录>/<project>-full.tar.gz"
```

★**文件名用纯 ASCII**（如 `dcp-review-v2-full.tar.gz`），不要用中文名——`bypy download` 对中文文件名报 Error 130（upload/list 正常）。

### 3. 上传 OPK

上传最新 OPK + 关键历史版本（不需要全部，保留最早/中间/最新即可）。

### 4. 验证可下载

```bash
bypy download "hermes/<目录>/<file>" "/tmp/verify.tar.gz"
```

★必须验证下载成功后再清理服务器。

### 5. 清理服务器

```bash
cd /root/<project> && rm -rf node_modules backend/dist web/dist *.opk
```

### 6. 恢复方式

```bash
bypy download "hermes/<目录>/<project>-full.tar.gz"
tar xzf <project>-full.tar.gz
cd <project> && npm install
# 继续开发/打包
```

## 实际案例

DCP 评审中心 v2（v1.11.33）归档时：
- 源码包: `dcp-review-v2-full.tar.gz`（238KB，65 个文件）
- OPK 版本: 保留 v1.11.14（最早）、v1.11.22、v1.11.27、v1.11.33（最新）
- 网盘路径: `/hermes/DCP评审插件/`
- 清理释放: ~772MB（node_modules 761MB + dist 2MB + 16 个 OPK 8.5MB）
- 源码保留在服务器（1.3MB），`npm install` 后即可恢复
