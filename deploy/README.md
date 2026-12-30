# 部署 AisleMap

以下步骤适用于全新、专用的 Ubuntu 26.04 服务器，使用固定公网 IPv4 和 Let's Encrypt 短期 IP 证书。对公网开放 TCP 80 和 443，续期也需要 80。SSH 只向管理端开放，心愿备份服务仅监听 `127.0.0.1:19163`。

## 1. 准备主机

在本地项目根目录执行。将下文所有 `192.0.2.10` 替换为同一个公网 IP。使用 SSH 密钥登录 `ubuntu`（需支持 `sudo -n`）或 `root`。首次连接时核对主机指纹。

```sh
PUBLIC_IP=192.0.2.10
SSH_HOST="ubuntu@$PUBLIC_IP"
ssh "$SSH_HOST"
```

以下服务器命令使用 root 权限。以 `ubuntu` 登录时先执行 `sudo -n -i`。保留此会话，另开本地终端并重新设置上面的两个变量，用于公网检查和发布。服务器上的 `sqlite3` 用于备份。

```sh
PUBLIC_IP=192.0.2.10
apt-get update
apt-get install -y nginx curl python3-venv ca-certificates sqlite3
install -d -m 0755 /srv/cpmap /srv/cpmap/releases /var/lib/cpmap-acme
```

## 2. 首次签发证书

在服务器上创建临时 HTTP 站点，只提供 ACME 验证文件，其余请求返回 503。下面的命令会停用 Ubuntu 默认站点，仅限新装专机。已有其他站点时请保留其配置，先检查监听地址和虚拟主机是否冲突。

```sh
(
    set -euC
    umask 022
    cat > /etc/nginx/sites-available/cpmap <<EOF
server {
    listen 80;
    server_name $PUBLIC_IP;
    location ^~ /.well-known/acme-challenge/ {
        root /var/lib/cpmap-acme;
        try_files \$uri =404;
    }
    location / { return 503; }
}
EOF
    ln -s /etc/nginx/sites-available/cpmap /etc/nginx/sites-enabled/cpmap
    if [ "$(readlink -f /etc/nginx/sites-enabled/default)" = /etc/nginx/sites-available/default ]; then
        unlink /etc/nginx/sites-enabled/default
    fi
    nginx -t
    systemctl enable --now nginx
    systemctl reload nginx
    install -d -m 0755 /var/lib/cpmap-acme/.well-known/acme-challenge
    printf 'cpmap-ok\n' > /var/lib/cpmap-acme/.well-known/acme-challenge/probe
)
```

从本地检查公网访问，应分别看到 `cpmap-ok` 和 `503`。

```sh
curl -fsS "http://$PUBLIC_IP/.well-known/acme-challenge/probe"
curl -sS -o /dev/null -w '%{http_code}\n' "http://$PUBLIC_IP/"
```

检查通过后在服务器上执行。首次申请时请亲自阅读 Certbot 展示的服务条款，自行决定是否接受。签发成功后确认 `/etc/letsencrypt/live/cpmap/` 下有 `fullchain.pem` 和 `privkey.pem`，再继续发布。

```sh
rm /var/lib/cpmap-acme/.well-known/acme-challenge/probe
python3 -m venv /srv/cpmap/certbot
/srv/cpmap/certbot/bin/python -m pip install 'certbot==5.12.1'
/srv/cpmap/certbot/bin/certbot certonly \
    --webroot --webroot-path /var/lib/cpmap-acme \
    --preferred-profile shortlived --ip-address "$PUBLIC_IP" --cert-name cpmap
```

## 3. 发布与验证

首次发布和后续更新都在本地项目根目录执行。需要项目指定的 Node.js、Python 3、OpenSSH、`tar` 和 `shasum`。公网地址同时用于 Nginx 和备份服务的来源校验，须与证书上的 IP 一致。

**同一站点一次只发布一个展会。** 省略 `--event` 始终选择 CP33，即使当前站点已经切到其他展会。下列两条命令分别检查 CP33 发布包和实际发布 CP33。`--check` 在本机完成构建、打包、解包和校验，不调用 SSH。

```sh
./deploy/publish.sh --check
./deploy/publish.sh "$SSH_HOST" "$PUBLIC_IP"
```

发布其他展会时，将 `EVENT` 设为 `events/` 下对应的目录名，即展会 ID 的小写形式。每次更新都显式选择该场次。标记为 `demo: true` 的演示数据只供本地预览，发布脚本会在连接主机前终止。

```sh
./deploy/publish.sh --check --event "$EVENT"
./deploy/publish.sh --event "$EVENT" "$SSH_HOST" "$PUBLIC_IP"
```

[发布脚本](publish.sh) 在独立临时目录构建，核对展会配置、页面、离线脚本和后端场次。每次发布只上传地图、自测页、`sw.js`、这三份静态资源的 gzip 副本、`records.py`、同次构建的 `server/event.txt` 和 `server/points.txt`、两份配置和校验清单。Nginx 的静态根目录为 `/srv/cpmap/current/cpmap`，不包含后端文件。证书、续期单元和数据库独立于发布包。

使用 [Nginx gzip_static 模块](https://nginx.org/en/docs/http/ngx_http_gzip_static_module.html) 在发布时准备好压缩文件。首次部署请用 `nginx -V 2>&1 | grep -- --with-http_gzip_static_module` 确认支持。脚本分别请求并核对压缩版和原文件，浏览器没有声明支持 gzip 时仍可下载原文件。

- 服务器校验文件后将版本保存在 `/srv/cpmap/releases/`，通过 `/srv/cpmap/current` 切换版本。
- 脚本按需覆盖 `/etc/nginx/sites-available/cpmap` 并重载 Nginx，按需安装 `/etc/systemd/system/cpmap-records.service` 并重启备份服务。切换展会或更新点位表时会重启备份服务。仅静态文件变化且服务正常时跳过重启和重载。

记录脚本输出的版本号及对应源码版本。脚本在服务器本机检查服务和页面，另从本地验证公网访问。

```sh
curl -fsSi "https://$PUBLIC_IP/cpmap/api/health"
curl -fsSI "https://$PUBLIC_IP/cpmap/"
curl -fsSI "https://$PUBLIC_IP/cpmap/check/"
```

健康检查应返回 `{"ok":true}`，响应头 `X-CPMap-Event` 应为本次发布的大写展会 ID。两个页面均应返回 200。用浏览器访问 `https://<公网 IP>/cpmap/`，在独立的 HTTPS 自测页 `/cpmap/check/` 运行检查。HTTP 也能打开地图，但备份接口仅支持 HTTPS，两种协议的浏览器存储相互独立。旧页面仍可使用本机清单，错场同步返回 404。详见[心愿备份说明](../server/README.md)。

## 4. 启用自动续期

首次部署或修改续期单元后，在本地项目根目录单独上传这两个文件。

```sh
scp deploy/cpmap-certbot.service deploy/cpmap-certbot.timer "$SSH_HOST":
```

在服务器上使用登录账户的主目录作为来源。若直接以 `root` 登录，改用 `LOGIN_HOME=/root`。

```sh
LOGIN_HOME=/home/ubuntu
install -m 0644 "$LOGIN_HOME/cpmap-certbot.service" "$LOGIN_HOME/cpmap-certbot.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now cpmap-certbot.timer
systemctl list-timers --all cpmap-certbot.timer
/srv/cpmap/certbot/bin/certbot renew --cert-name cpmap --dry-run --run-deploy-hooks \
    --deploy-hook '/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx'
```

演练会实际检查并重载 Nginx。[定时器](cpmap-certbot.timer) 每天按服务器时间在 00:00 和 12:00 后随机延迟最多 30 分钟检查续期。[续期服务](cpmap-certbot.service) 成功更新证书后会检查并重载 Nginx。定期检查证书到期时间和续期日志。

```sh
/srv/cpmap/certbot/bin/certbot certificates --cert-name cpmap
journalctl -u cpmap-certbot.service -n 50 --no-pager
```

## 5. 备份与回退

CP33 的心愿数据库沿用 `/var/lib/cpmap/records.sqlite3`，其他展会分别保存在 `/var/lib/cpmap/records.<大写展会 ID>.sqlite3`。切换展会保留各场数据库。定期在服务器上为每一场做 SQLite 在线备份，尤其在升级后端前。逐一确认完整性检查返回 `ok`，再将快照加密并保存到其他主机。快照含用户备注和凭证摘要，请限制访问。

```sh
install -d -m 0700 /var/backups/cpmap
for db in /var/lib/cpmap/records*.sqlite3; do
    test -f "$db" || continue
    name=$(basename "$db" .sqlite3)
    snapshot="/var/backups/cpmap/$name-$(date -u +%Y%m%dT%H%M%SZ).sqlite3"
    printf '%s\n' "$snapshot"
    (umask 077 && sqlite3 -readonly "$db" ".backup '$snapshot'") &&
        sqlite3 -readonly "$snapshot" 'PRAGMA quick_check;'
done
```

发布检查失败时脚本会尝试恢复上一个版本及配置。用 `readlink /srv/cpmap/current` 核对当前版本，检查 `journalctl -u cpmap-records.service` 和 `/var/log/nginx/cpmap.error.log`。需要手动回退时，在已验证的旧版源码目录中用目标展会的发布参数重新发布，重复第 3 步的公网验证。切回 CP33 仍可使用原先的无场次参数命令。

普通回退保留数据库。只有确需恢复数据时，才停止 `cpmap-records.service`，将现有数据库及其 `-wal`、`-shm` 等伴随文件一起移到安全位置。恢复经过校验的兼容快照，保留原属主和权限，再启动服务并验证。恢复会丢失快照之后的写入。
