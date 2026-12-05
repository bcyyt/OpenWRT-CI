# SPDX-License-Identifier: GPL-2.0-or-later
# luci-app-fanctl: PWM fan control for Askey SBE1V1K (dual-channel CPU/PHY + 6-sensor monitoring)
# Files land in ./files/ via Scripts/Packages.sh (no download, static injection)

# $(CURDIR) points at the buildroot root during recipes, and $(MAKEFILE_LIST)
# grows with every include, so resolve the package directory before rules.mk
# (OpenWrt's built-in PKG_DIR points at $(TOPDIR)/include, not this package).
PKG_DIR:=$(patsubst %/,%,$(dir $(abspath $(lastword $(MAKEFILE_LIST)))))

include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-fanctl
PKG_VERSION:=1.0.0
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk


define Package/luci-app-fanctl
  SECTION:=luci
  CATEGORY:=LuCI
  TITLE:=PWM fan control for Askey SBE1V1K
  DEPENDS:=+luci-base
  PKGARCH:=all
endef

define Package/luci-app-fanctl/description
  Dual-channel linear PWM fan control for Askey SBE1V1K (IPQ9574).
  Control: SoC CPU (max cpu0-3) and 10G PHY (RTL8261BE), linear temp->PWM
  with dead-zone and slew limiting. Monitoring only: NSS/NAND/WiFi/SoC.
  UCI configurable, hot-reload on config change, LuCI live dual-curve chart.
endef

define Package/luci-app-fanctl/conffiles
/etc/config/fanctl
endef

define Build/Prepare
	rm -rf $(PKG_BUILD_DIR)
	mkdir -p $(PKG_BUILD_DIR)
	$(CP) $(PKG_DIR)/files/. $(PKG_BUILD_DIR)/
endef

define Build/Compile
endef

define Package/luci-app-fanctl/install
	$(INSTALL_DIR) $(1)/usr/bin
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/fanctl-daemon $(1)/usr/bin/fanctl
	$(INSTALL_DIR) $(1)/etc/init.d
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/fanctl-initd $(1)/etc/init.d/fanctl
	$(INSTALL_DIR) $(1)/etc/config
	$(INSTALL_CONF) $(PKG_BUILD_DIR)/fanctl-config $(1)/etc/config/fanctl
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/fanctl-view.js $(1)/www/luci-static/resources/view/fanctl.js
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/fanctl-menu.json $(1)/usr/share/luci/menu.d/luci-app-fanctl.json
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) $(PKG_BUILD_DIR)/fanctl-acl.json $(1)/usr/share/rpcd/acl.d/luci-app-fanctl.json
endef

$(eval $(call BuildPackage,luci-app-fanctl))
