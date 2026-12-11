# SPDX-License-Identifier: GPL-2.0-or-later
# luci-app-emmc-status: eMMC 体检（健康度/设备身份/链路/分区 + 阈值告警）
# Files land in ./files/ via Scripts/Packages.sh (no download, static injection)

PKG_DIR:=$(patsubst %/,%,$(dir $(abspath $(lastword $(MAKEFILE_LIST)))))

include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-emmc-status
PKG_VERSION:=1.0.0
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0-or-later
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-emmc-status
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=eMMC health dashboard
  DEPENDS:=+luci-base +rpcd +mmc-utils +curl
  PKGARCH:=all
endef

define Package/luci-app-emmc-status/description
 eMMC health dashboard: Life Time A/B and Pre EOL from sysfs, device identity,
 negotiated link speed (HS400/HS200) and partition usage, plus threshold alerts
 (life / partition usage) delivered to syslog or an optional webhook.
 State is kept in RAM; nothing is written to flash periodically.
endef

define Package/luci-app-emmc-status/conffiles
/etc/config/emmc-monitor
endef

define Build/Prepare
	rm -rf $(PKG_BUILD_DIR)
	mkdir -p $(PKG_BUILD_DIR)
	$(CP) $(PKG_DIR)/files/. $(PKG_BUILD_DIR)/
endef

define Build/Compile
endef

define Package/luci-app-emmc-status/install
	$(INSTALL_DIR) $(1)/usr/libexec
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/emmc-info $(1)/usr/libexec/emmc-info
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/emmc-alert $(1)/usr/libexec/emmc-alert
	$(INSTALL_DIR) $(1)/etc/config
	$(INSTALL_CONF) $(PKG_BUILD_DIR)/emmc-config $(1)/etc/config/emmc-monitor
	$(INSTALL_DIR) $(1)/etc/uci-defaults
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/emmc-uci-defaults $(1)/etc/uci-defaults/99-emmc-monitor
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/emmc-view.js $(1)/www/luci-static/resources/view/emmc-status.js
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/emmc-menu.json $(1)/usr/share/luci/menu.d/luci-app-emmc-status.json
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/emmc-acl.json $(1)/usr/share/rpcd/acl.d/luci-app-emmc-status.json
endef

$(eval $(call BuildPackage,luci-app-emmc-status))
