ARG RUNTIME
FROM ${RUNTIME} AS runtime
FROM scratch
COPY --from=runtime /bin/ /bin/
COPY --from=runtime /etc/ /etc/
COPY --from=runtime /lib/ /lib/
COPY --from=runtime /sbin/ /sbin/
COPY --from=runtime /usr/ /usr/
COPY --from=runtime /var/ /var/
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin CADDY_VERSION=v2.11.4 XDG_CONFIG_HOME=/config XDG_DATA_HOME=/data
USER root
WORKDIR /srv
RUN mkdir -p /data /config /tmp /root /run && chmod 1777 /tmp && caddy list-modules | grep -x http.handlers.waf
EXPOSE 80 443 443/udp 2019
CMD ["caddy","run","--config","/etc/caddy/Caddyfile","--adapter","caddyfile"]
