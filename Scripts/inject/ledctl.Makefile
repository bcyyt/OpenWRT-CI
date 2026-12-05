# SPDX-License-Identifier: GPL-2.0-or-later
# ledctl: RGB status LED effects for Askey SBE1V1K (boot=blue kernel, online=green,
# offline=yellow, upgrade=rgb-cycle, failsafe=red kernel). Files land in ./files/
# via Scripts/Packages.sh (no download, static injection).

PKG_DIR:=$(patsubst %/,%,$(dir $(abspath $(lastword $(MAKEFILE_LIST)))))

include $(TOPDIR)/rules.mk

PKG_NAME:=ledctl
PKG_VERSION:=1.0.0
PKG_RELEASE:=1
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk


define Package/ledctl
  SECTION:=base
  CATEGORY:=Base system
  TITLE:=RGB status LED effects for Askey SBE1V1K
  DEPENDS:=+phytool
  PKGARCH:=all
endef

define Package/ledctl/description
  SBE1V1K RGB status LED daemon: online=green, offline=yellow (dual-PING
  probe), upgrade=RGB cycle, boot=blue and failsafe=red (kernel aliases).
  Silent no-op on boards without the rgb status LEDs.
endef

define Package/ledctl/conffiles
/etc/config/ledctl
endef

define Build/Prepare
        rm -rf $(PKG_BUILD_DIR)
        mkdir -p $(PKG_BUILD_DIR)
        $(CP) $(PKG_DIR)/files/. $(PKG_BUILD_DIR)/
endef

define Build/Compile
endef

define Package/ledctl/install
        $(INSTALL_DIR) $(1)/usr/bin
        $(INSTALL_BIN) $(PKG_BUILD_DIR)/ledctl-daemon $(1)/usr/bin/ledctl
        $(INSTALL_DIR) $(1)/etc/init.d
        $(INSTALL_BIN) $(PKG_BUILD_DIR)/ledctl-initd $(1)/etc/init.d/ledctl
        $(INSTALL_DIR) $(1)/etc/config
        $(INSTALL_CONF) $(PKG_BUILD_DIR)/ledctl-config $(1)/etc/config/ledctl
        $(INSTALL_DIR) $(1)/etc/uci-defaults
        $(INSTALL_BIN) $(PKG_BUILD_DIR)/ledctl-portleds $(1)/etc/uci-defaults/99-ledctl-port-leds
endef

$(eval $(call BuildPackage,ledctl))
