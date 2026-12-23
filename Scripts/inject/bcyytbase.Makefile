# SPDX-License-Identifier: MIT
# bcyyt-base: firstboot fixed settings (self-made, standalone)
# Files land in ./files/ via Scripts/Packages.sh (no download, static injection)

PKG_DIR:=$(patsubst %/,%,$(dir $(abspath $(lastword $(MAKEFILE_LIST)))))

include $(TOPDIR)/rules.mk

PKG_NAME:=bcyyt-base
PKG_VERSION:=1.0
PKGARCH:=all

include $(INCLUDE_DIR)/package.mk

define Package/bcyyt-base
  SECTION:=base
  CATEGORY:=Base system
  TITLE:=bcyyt firstboot base settings
  URL:=https://gitee.com/bcyyt/my-openwrt
  DEPENDS:=+firewall4
  PKGARCH:=all
endef

define Build/Prepare
        rm -rf $(PKG_BUILD_DIR)
        mkdir -p $(PKG_BUILD_DIR)
        $(CP) $(PKG_DIR)/files/. $(PKG_BUILD_DIR)/
endef

define Build/Compile
endef

define Package/bcyyt-base/install
        $(INSTALL_DIR) $(1)/etc/uci-defaults
        $(INSTALL_BIN) $(PKG_BUILD_DIR)/bcyyt-base-defaults $(1)/etc/uci-defaults/99-bcyyt-base
        $(INSTALL_BIN) $(PKG_BUILD_DIR)/bcyyt-qos-priority $(1)/etc/uci-defaults/92-bcyyt-qos
endef

$(eval $(call BuildPackage,bcyyt-base))
