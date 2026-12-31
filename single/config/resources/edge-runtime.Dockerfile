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
WORKDIR /srv
RUN mkdir -p /data /config /tmp /run && chmod 1777 /tmp \
    && chmod 0755 /usr/bin/caddy && chown 10001:10001 /data /config
USER 10001:10001
RUN caddy list-modules | grep -x http.handlers.waf
EXPOSE 80 443 443/udp 2019
CMD ["caddy","run","--config","/etc/caddy/Caddyfile","--adapter","caddyfile"]
