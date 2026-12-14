---
sidebar_position: 16
title: "Yuanbao"
description: "Yuanbao moved out of Cmdr core into the yuanbao Cmdr Labs plugin"
---

# Yuanbao

:::warning[Cmdr Labs plugin]
Yuanbao is now a Cmdr Labs plugin: built by Nous Research, not supported, and likely not maintained going forward. Fixes from the community are welcome.
:::

The [Yuanbao](https://yuanbao.tencent.com/) gateway platform and its `yb_*` tools (`yb_query_group_info`, `yb_query_group_members`, `yb_send_dm`, `yb_search_sticker`, `yb_send_sticker`) are no longer part of Cmdr core. They ship as the `yuanbao` plugin in [NousResearch/hermes-labs-plugins](https://github.com/NousResearch/hermes-labs-plugins/tree/main/yuanbao), which carries the full setup guide.

## Install

```bash
cmdr plugins install yuanbao
```

Plugins are installed per agent; use `cmdr -p <profile> plugins install yuanbao` for another agent. Restart the gateway afterwards so it serves the platform.

Every name stays the same: the `YUANBAO_*` environment variables (`YUANBAO_APP_ID` or the legacy `YUANBAO_APP_KEY`, `YUANBAO_APP_SECRET`, `YUANBAO_HOME_CHANNEL`, ...), the `platforms.yuanbao` block (and the legacy `gateway.yuanbao` block) in `config.yaml`, the `yuanbao` toolset and the tool names.

:::info[Upgrading from a release that bundled Yuanbao]
Nothing to do. Every agent that was already using Yuanbao (`YUANBAO_APP_ID` or `YUANBAO_APP_KEY` plus `YUANBAO_APP_SECRET` in its `.env`, `platforms.yuanbao` enabled in `config.yaml`, or the `yuanbao` / `cmdr-yuanbao` toolset listed for another platform) gets the plugin installed automatically from the catalog by `cmdr update`, or the first time it starts (agent or gateway start; this honours `security.allow_lazy_installs`). A failed attempt is retried with a backoff; `cmdr update` always retries. This happens once per agent: if you later remove the plugin (`cmdr plugins remove yuanbao`), it stays removed.
:::
