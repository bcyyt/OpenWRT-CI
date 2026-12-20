# SPDX-License-Identifier: GPL-2.0-or-later
# luci-app-ledctl: 状态灯与存储（面板 RGB 守护配置 + 网口灯/eMMC 活动灯/逐颗灯自定义 + eMMC 体检）
# Files land in ./files/ via Scripts/Packages.sh (no download, static injection)

PKG_DIR:=$(patsubst %/,%,$(dir $(abspath $(lastword $(MAKEFILE_LIST)))))

include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-ledctl
PKG_VERSION:=1.6.0
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0-or-later
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-ledctl
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=Status LED and eMMC dashboard
  DEPENDS:=+luci-base +rpcd +ledctl
  PKGARCH:=all
endef

define Package/luci-app-ledctl/description
 One page for every LED on the box plus eMMC health: configure the ledctl
 RGB daemon (probe interval, ping targets), test colors, and set each LED
 individually (mmc0 activity, heartbeat, timer, always-on, off). Reads Life
 Time / Pre EOL / partition usage / dmesg errors. Port LEDs are not managed
 here since 2026-12-20 (reverted to upstream PHY behaviour).
 Custom LED settings persist via /etc/config/ledctl and are replayed at boot
 by /etc/init.d/ledctl-leds.
endef

define Package/luci-app-ledctl/conffiles
/etc/config/ledctl
endef

define Build/Prepare
	rm -rf $(PKG_BUILD_DIR)
	mkdir -p $(PKG_BUILD_DIR)
	$(CP) $(PKG_DIR)/files/. $(PKG_BUILD_DIR)/
endef

define Build/Compile
endef

# 包名与 init 名不同，default_postinst 不会自动 enable，这里显式启用
define Package/luci-app-ledctl/postinst
#!/bin/sh
[ -x /etc/init.d/ledctl-leds ] && /etc/init.d/ledctl-leds enable
exit 0
endef

define Package/luci-app-ledctl/install
	$(INSTALL_DIR) $(1)/usr/libexec
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/ledctlapp-ctl $(1)/usr/libexec/ledctl-ctl
	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/ledctlapp-initd $(1)/etc/init.d/ledctl-leds
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/ledctlapp-view.js $(1)/www/luci-static/resources/view/ledctl.js
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/ledctlapp-menu.json $(1)/usr/share/luci/menu.d/luci-app-ledctl.json
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/ledctlapp-acl.json $(1)/usr/share/rpcd/acl.d/luci-app-ledctl.json
endef

$(eval $(call BuildPackage,luci-app-ledctl))
