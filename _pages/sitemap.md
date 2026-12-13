---
layout: archive
title: "网站地图"
permalink: /sitemap/
author_profile: true
---

{% assign data = site.data.site_content %}

- [个人主页](/)
{% if data.website.cv.visible != false %}- [个人简历](/cv/){% endif %}
{% for link in site.data.navigation.main %}
  {% if link.section %}
    {% assign section_visible = true %}
    {% if link.section == 'awards' and data.website.awards.visible == false %}{% assign section_visible = false %}{% endif %}
    {% assign published_items = data[link.section] | where: "published", true | where_exp: "item", "item.archived != true" %}
    {% if published_items.size > 0 and section_visible %}- [{{ link.title }}]({{ link.url }}){% endif %}
  {% endif %}
{% endfor %}
- [已归档](/archived/)
- [XML 网站地图](/sitemap.xml)
