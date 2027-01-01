---
permalink: /talks/
title: "分享与讲座"
description: "公开分享、课程汇报与学术讲座记录。"
author_profile: true
redirect_from:
  - /talks-presentations/
---
{% assign data = site.data.site_content %}
{% include content/page-intro.html key="talks" %}
{% include content/blog-feed.html id="talks" items=data.talks empty_message="暂无公开分享或讲座。" %}
